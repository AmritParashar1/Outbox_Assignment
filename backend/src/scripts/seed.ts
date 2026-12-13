/**
 * Seeds a demo user, two Ethereal senders and a few scheduled emails.
 *
 *   npm run seed              -> demo data (3 emails)
 *   npm run loadtest          -> 1000 emails scheduled at the same time
 *   npx tsx src/scripts/seed.ts --load 250
 *
 * The script only produces data; the worker in the API process sends it.
 */
import { config } from "../config";
import { prisma } from "../db/prisma";
import { queueConnection, redis } from "../db/redis";
import { logger } from "../lib/logger";
import { hashPassword } from "../lib/password";
import { emailQueue } from "../queue/queue";
import { ensureEmailIndex } from "../services/elasticsearch";
import { syncEmailToSearchIndex } from "../services/search-index";
import { createEtherealSender } from "../services/senders";
import type { Sender } from "@prisma/client";

function loadCountFromArgs(): number {
  const index = process.argv.indexOf("--load");
  if (index === -1) return 0;
  const raw = process.argv[index + 1];
  const parsed = Number.parseInt(raw ?? "1000", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1000;
}

async function getOrCreateSenders(userId: string): Promise<Sender[]> {
  const existing = await prisma.sender.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
  });
  if (existing.length >= 2) return existing;

  const created: Sender[] = [];
  for (const name of ["Ava from ReachInbox", "Noah from ReachInbox"]) {
    try {
      created.push(await createEtherealSender({ userId, name }));
    } catch (error) {
      logger.error(
        { err: error },
        "Could not create an Ethereal account – check your internet connection",
      );
      throw error;
    }
  }

  return [...existing, ...created];
}

async function main(): Promise<void> {
  const loadCount = loadCountFromArgs();

  const existingUser = await prisma.user.findUnique({
    where: { email: config.demoUserEmail },
  });
  const user = existingUser
    ? await prisma.user.update({
        where: { id: existingUser.id },
        data: {
          passwordHash:
            existingUser.passwordHash ?? hashPassword(config.demoUserPassword),
        },
      })
    : await prisma.user.create({
        data: {
          email: config.demoUserEmail,
          name: "Demo User",
          passwordHash: hashPassword(config.demoUserPassword),
        },
      });

  logger.info(
    { userId: user.id, email: user.email },
    `Demo user ready (local demo password: ${config.demoUserPassword})`,
  );

  const senders = await getOrCreateSenders(user.id);
  logger.info(
    { senders: senders.map((sender) => sender.email) },
    "Senders ready",
  );

  await ensureEmailIndex();

  if (loadCount > 0) {
    const scheduledAt = new Date(Date.now() + 60_000);
    const rows = await prisma.email.createManyAndReturn({
      data: Array.from({ length: loadCount }, (_, index) => ({
        userId: user.id,
        senderId: senders[index % senders.length]!.id,
        to: `prospect${index + 1}@example.com`,
        subject: `Load test #${index + 1}`,
        body: `Hi,\n\nThis is load-test email #${index + 1}. It was scheduled for roughly the same time as ${loadCount - 1} others.\n\nCheers,\nReachInbox`,
        scheduledAt,
        status: "SCHEDULED" as const,
      })),
    });

    await emailQueue.addBulk(
      rows.map((row) => ({
        name: "send-email",
        data: { emailId: row.id },
        opts: { jobId: row.id, delay: Math.max(0, scheduledAt.getTime() - Date.now()) },
      })),
    );

    logger.info(
      { count: rows.length, scheduledAt: scheduledAt.toISOString() },
      "Load-test emails scheduled",
    );
  } else {
    const demoEmails = [
      {
        to: "alex@example.com",
        subject: "Quick idea for your outreach",
        body: "Hi Alex,\n\nLoved your recent launch. We help teams reply to high-intent leads faster using AI-driven sequences.\n\nOpen to a quick chat this week?\n\nBest,\nAva",
        minutesFromNow: 2,
      },
      {
        to: "priya@example.com",
        subject: "Following up on my last note",
        body: "Hi Priya,\n\nJust floating this back to the top of your inbox. Happy to send over a 2-minute demo if that helps.\n\nCheers,\nNoah",
        minutesFromNow: 10,
      },
      {
        to: "sam@example.com",
        subject: "A tiny slice of ReachInbox under the hood",
        body: "Hi Sam,\n\nThis email was scheduled through BullMQ delayed jobs, persisted in Redis, and sent over Ethereal SMTP.\n\n— the scheduler",
        minutesFromNow: 60,
      },
    ];

    for (const [index, demo] of demoEmails.entries()) {
      const scheduledAt = new Date(Date.now() + demo.minutesFromNow * 60_000);
      const email = await prisma.email.create({
        data: {
          userId: user.id,
          senderId: senders[index % senders.length]!.id,
          to: demo.to,
          subject: demo.subject,
          body: demo.body,
          scheduledAt,
        },
      });
      await emailQueue.add(
        "send-email",
        { emailId: email.id },
        { jobId: email.id, delay: demo.minutesFromNow * 60_000 },
      );
      await syncEmailToSearchIndex(email.id);
    }

    logger.info({ count: demoEmails.length }, "Demo emails scheduled");
  }

  logger.info("Seed complete. Start the backend to process the queue.");
}

main()
  .catch((error) => {
    logger.error({ err: error }, "Seed failed");
    process.exitCode = 1;
  })
  .finally(async () => {
    await emailQueue.close().catch(() => undefined);
    await queueConnection.quit().catch(() => undefined);
    await redis.quit().catch(() => undefined);
    await prisma.$disconnect().catch(() => undefined);
  });
