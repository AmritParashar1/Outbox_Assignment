import { DelayedError, Worker } from "bullmq";
import { config } from "../config";
import { prisma } from "../db/prisma";
import { workerConnection } from "../db/redis";
import { logger } from "../lib/logger";
import { sendEmailViaSmtp } from "../services/mailer";
import { consumeSendSlot } from "../services/rate-limiter";
import { syncEmailToSearchIndex } from "../services/search-index";
import { notifyRateLimitHit } from "../services/slack";
import { JOB_NAME, QUEUE_NAME, type EmailJobData } from "./queue";

let worker: Worker<EmailJobData> | null = null;

/**
 * The worker is the only place that talks to SMTP.
 *
 * Order of operations per job:
 *   1. load + skip already-sent/cancelled emails (idempotency)
 *   2. atomically consume an hourly slot in Redis (per sender + optional global)
 *   3. if over the limit -> move job to the next window (never fail/drop)
 *   4. mark PROCESSING, send via the sender's Ethereal SMTP account
 *   5. persist SENT (or retry/FAILED) and update Elasticsearch
 *
 * BullMQ's worker `limiter` enforces the minimum gap between two sends across
 * all workers, while the per-sender hourly quota is enforced with the Redis
 * Lua counter above.
 */
export function startEmailWorker(): Worker<EmailJobData> {
  if (worker) return worker;

  worker = new Worker<EmailJobData>(
    QUEUE_NAME,
    async (job) => {
      if (job.name !== JOB_NAME) {
        logger.warn({ jobId: job.id, name: job.name }, "Unknown job type – skipping");
        return { skipped: "unknown_job" };
      }

      const email = await prisma.email.findUnique({
        where: { id: job.data.emailId },
        include: { sender: true },
      });

      if (!email) {
        logger.warn({ emailId: job.data.emailId }, "Email no longer exists – dropping job");
        return { skipped: "missing" };
      }
      if (email.status === "SENT") {
        logger.info({ emailId: email.id }, "Email already sent – skipping duplicate attempt");
        return { skipped: "already_sent" };
      }
      if (email.status === "CANCELLED") {
        return { skipped: "cancelled" };
      }

      const sender = email.sender;
      if (!sender) {
        await prisma.email.update({
          where: { id: email.id },
          data: {
            status: "FAILED",
            lastError: "Sender no longer exists.",
            nextAttemptAt: null,
          },
        });
        await syncEmailToSearchIndex(email.id);
        return { skipped: "sender_missing" };
      }

      const senderLimit = sender.hourlyLimit ?? config.worker.hourlyLimitPerSender;

      const decision = await consumeSendSlot(sender.id, senderLimit);

      if (!decision.allowed) {
        const retryAt = decision.retryAt ?? Date.now() + 60_000;

        await prisma.email.update({
          where: { id: email.id },
          data: {
            status: "RESCHEDULED",
            nextAttemptAt: new Date(retryAt),
          },
        });
        await syncEmailToSearchIndex(email.id);

        // Notify Slack (once per sender/window) without letting a Slack failure
        // break scheduling.
        try {
          await notifyRateLimitHit({
            userId: email.userId,
            senderId: sender.id,
            senderEmail: sender.email,
            senderName: sender.name,
            windowStart: decision.windowStart,
            limit: senderLimit,
          });
        } catch (error) {
          logger.warn({ err: error, senderId: sender.id }, "Slack notification failed");
        }

        // Park the job in the next hour window and tell BullMQ not to mark it
        // as failed/completed.
        if (!job.token) {
          throw new Error("Missing BullMQ lock token while rescheduling job");
        }
        await job.moveToDelayed(retryAt, job.token);
        throw new DelayedError();
      }

      await prisma.email.update({
        where: { id: email.id },
        data: {
          status: "PROCESSING",
          nextAttemptAt: null,
          attempts: { increment: 1 },
        },
      });
      await syncEmailToSearchIndex(email.id);

      logger.info(
        {
          emailId: email.id,
          sender: sender.email,
          to: email.to,
          attempt: job.attemptsMade + 1,
          senderCount: decision.senderCount,
          senderLimit,
        },
        "Sending scheduled email",
      );

      try {
        const result = await sendEmailViaSmtp(sender, {
          to: email.to,
          subject: email.subject,
          body: email.body,
        });

        await prisma.email.update({
          where: { id: email.id },
          data: {
            status: "SENT",
            sentAt: new Date(),
            messageId: result.messageId,
            previewUrl: result.previewUrl,
            lastError: null,
            nextAttemptAt: null,
          },
        });
        await syncEmailToSearchIndex(email.id);

        return {
          sent: true,
          messageId: result.messageId,
          previewUrl: result.previewUrl,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const isFinalAttempt =
          job.attemptsMade + 1 >= (job.opts.attempts ?? config.worker.maxAttempts);

        await prisma.email.update({
          where: { id: email.id },
          data: {
            status: isFinalAttempt ? "FAILED" : "SCHEDULED",
            lastError: message,
            nextAttemptAt: isFinalAttempt
              ? null
              : new Date(Date.now() + Math.pow(2, job.attemptsMade) * 5_000),
          },
        });
        await syncEmailToSearchIndex(email.id);

        logger.error(
          {
            emailId: email.id,
            attempt: job.attemptsMade + 1,
            isFinalAttempt,
            err: message,
          },
          "Email send failed",
        );

        throw error;
      }
    },
    {
      connection: workerConnection,
      concurrency: config.worker.concurrency,
      // Minimum gap between two SMTP sends, shared across all workers via Redis.
      limiter:
        config.worker.minDelayMs > 0
          ? { max: 1, duration: config.worker.minDelayMs }
          : undefined,
    },
  );

  worker.on("completed", (job, result) => {
    logger.info({ jobId: job.id, result }, "Job completed");
  });

  worker.on("failed", (job, error) => {
    if (!job) return;
    logger.error(
      { jobId: job.id, attemptsMade: job.attemptsMade, err: error.message },
      "Job failed",
    );
  });

  worker.on("error", (error) => {
    logger.error({ err: error }, "Worker error");
  });

  logger.info(
    {
      queue: QUEUE_NAME,
      concurrency: config.worker.concurrency,
      minDelayMs: config.worker.minDelayMs,
      hourlyLimitPerSender: config.worker.hourlyLimitPerSender,
      hourlyLimitGlobal: config.worker.hourlyLimitGlobal,
    },
    "Email worker started",
  );

  return worker;
}

export async function stopEmailWorker(): Promise<void> {
  if (!worker) return;
  await worker.close();
  worker = null;
}
