import { app } from "./app";
import { config } from "./config";
import { prisma } from "./db/prisma";
import { redis } from "./db/redis";
import { logger } from "./lib/logger";
import { emailQueue } from "./queue/queue";
import { startEmailWorker, stopEmailWorker } from "./queue/worker";
import {
  closeElasticsearch,
  ensureEmailIndex,
} from "./services/elasticsearch";
import { closeTransports } from "./services/mailer";

async function main(): Promise<void> {
  await prisma.$connect();
  logger.info("PostgreSQL connected");

  await redis.ping();
  logger.info("Redis connected");

  if (config.jwt.secret.startsWith("dev-only-secret")) {
    logger.warn("Using the default JWT secret. Set JWT_SECRET before deploying.");
  }
  if (!config.google.enabled) {
    logger.warn("Google OAuth is not configured – the dashboard will offer dev login.");
  }
  if (!config.slack.enabled) {
    logger.warn("Slack OAuth is not configured – Slack connect will be unavailable.");
  }

  await ensureEmailIndex();
  startEmailWorker();

  const server = app.listen(config.port, () => {
    logger.info(`API listening on ${config.backendUrl}`);
    logger.info(`BullMQ dashboard on ${config.backendUrl}/admin/queues`);
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Graceful shutdown started");

    server.close();
    try {
      await stopEmailWorker();
      await emailQueue.close();
      await closeTransports();
      await closeElasticsearch();
      await prisma.$disconnect();
      await redis.quit();
    } catch (error) {
      logger.error({ err: error }, "Error during shutdown");
    }

    logger.info("Shutdown complete");
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("unhandledRejection", (reason) => {
    logger.error({ err: reason }, "Unhandled promise rejection");
  });
}

main().catch((error) => {
  logger.error({ err: error }, "Failed to start backend");
  process.exit(1);
});
