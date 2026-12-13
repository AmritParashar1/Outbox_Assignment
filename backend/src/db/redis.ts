import { Redis, type RedisOptions } from "ioredis";
import { config } from "../config";
import { logger } from "../lib/logger";

const baseOptions: RedisOptions = {
  // BullMQ requires this to be null; it also works fine for our counters.
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  retryStrategy: (times) => Math.min(times * 200, 3000),
};

export function createRedis(options: RedisOptions = {}): Redis {
  return new Redis(config.redisUrl, { ...baseOptions, ...options });
}

/**
 * Shared connection for rate-limit counters, OAuth state and small keys.
 * Never used for blocking commands (that would stall the event loop).
 */
export const redis = createRedis({ maxRetriesPerRequest: 2 });

/** Dedicated connection used by the Queue producer. */
export const queueConnection = createRedis();

/** Dedicated connection used by the Worker (blocking reads). */
export const workerConnection = createRedis();

for (const [name, connection] of [
  ["shared", redis],
  ["queue", queueConnection],
  ["worker", workerConnection],
] as const) {
  connection.on("error", (error) => {
    logger.warn({ err: error, connection: name }, "Redis connection error");
  });
}
