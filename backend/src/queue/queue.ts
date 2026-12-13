import { Queue, type JobsOptions } from "bullmq";
import { config } from "../config";
import { queueConnection } from "../db/redis";
import { logger } from "../lib/logger";

export interface EmailJobData {
  emailId: string;
}

export const QUEUE_NAME = config.worker.queueName;
export const JOB_NAME = "send-email";

export const defaultJobOptions: JobsOptions = {
  attempts: config.worker.maxAttempts,
  backoff: { type: "exponential", delay: 5_000 },
  removeOnComplete: { age: 7 * 24 * 60 * 60, count: 10_000 },
  removeOnFail: { age: 30 * 24 * 60 * 60 },
};

export const emailQueue = new Queue<EmailJobData>(QUEUE_NAME, {
  connection: queueConnection,
  defaultJobOptions,
});

/**
 * Adds (or re-adds) an email as a BullMQ *delayed* job.
 *
 * `jobId` is the email UUID which makes the enqueue idempotent: BullMQ will
 * ignore a second add of the same id while the job still exists in Redis.
 * Persistence across restarts is handled by Redis itself (delayed set).
 */
export async function enqueueEmail(email: {
  id: string;
  scheduledAt: Date;
}): Promise<{ jobId: string; delayMs: number }> {
  const delayMs = Math.max(0, email.scheduledAt.getTime() - Date.now());

  const job = await emailQueue.add(
    JOB_NAME,
    { emailId: email.id },
    {
      ...defaultJobOptions,
      jobId: email.id,
      delay: delayMs,
    },
  );

  logger.debug({ emailId: email.id, delayMs, jobId: job.id }, "Email enqueued");
  return { jobId: job.id ?? email.id, delayMs };
}

/** Best-effort removal of a still-pending job (delayed / waiting). */
export async function removeEmailJob(emailId: string): Promise<void> {
  try {
    const job = await emailQueue.getJob(emailId);
    if (!job) return;
    const state = await job.getState();
    if (state === "delayed" || state === "waiting" || state === "prioritized") {
      await job.remove();
      logger.debug({ emailId, state }, "Removed pending BullMQ job");
    }
  } catch (error) {
    logger.warn({ emailId, err: error }, "Could not remove BullMQ job");
  }
}
