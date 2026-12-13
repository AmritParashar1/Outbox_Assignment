import { config } from "../config";
import { redis } from "../db/redis";
import { HOUR_MS, currentHourWindow, nextHourWindow } from "../lib/time";
import { logger } from "../lib/logger";

export interface RateLimitDecision {
  allowed: boolean;
  /** Number of sends already consumed in this sender's current window. */
  senderCount: number;
  senderLimit: number;
  globalCount: number;
  globalLimit: number;
  windowStart: number;
  /** When allowed=false: epoch ms at which the job should be retried. */
  retryAt?: number;
}

/** Atomic "check both limits, then consume" script. */
const CONSUME_SCRIPT = `
local senderKey = KEYS[1]
local globalKey = KEYS[2]
local senderLimit = tonumber(ARGV[1])
local globalLimit = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])

local senderCount = tonumber(redis.call('GET', senderKey) or '0')
if senderCount >= senderLimit then
  return {0, senderCount, 0}
end

local globalCount = 0
if globalLimit > 0 then
  globalCount = tonumber(redis.call('GET', globalKey) or '0')
  if globalCount >= globalLimit then
    return {0, senderCount, globalCount}
  end
end

senderCount = redis.call('INCR', senderKey)
if senderCount == 1 then
  redis.call('PEXPIRE', senderKey, ttl)
end

if globalLimit > 0 then
  globalCount = redis.call('INCR', globalKey)
  if globalCount == 1 then
    redis.call('PEXPIRE', globalKey, ttl)
  end
end

return {1, senderCount, globalCount}
`;

const GLOBAL_DISABLED_KEY = "rl:global:disabled";

export function senderUsageKey(senderId: string, windowStart: number): string {
  return `rl:sender:${senderId}:${windowStart}`;
}

export function globalUsageKey(windowStart: number): string {
  return `rl:global:${windowStart}`;
}

export async function readSenderUsage(
  senderId: string,
  windowStart: number = currentHourWindow(),
): Promise<number> {
  const raw = await redis.get(senderUsageKey(senderId, windowStart));
  const value = Number.parseInt(raw ?? "0", 10);
  return Number.isFinite(value) ? value : 0;
}

export async function readGlobalUsage(
  windowStart: number = currentHourWindow(),
): Promise<number> {
  const raw = await redis.get(globalUsageKey(windowStart));
  const value = Number.parseInt(raw ?? "0", 10);
  return Number.isFinite(value) ? value : 0;
}

/**
 * Atomically consumes one send slot for `senderId` in the current UTC hour.
 * Both the per-sender and optional global counters live in Redis, so the
 * limit is enforced consistently across every worker/instance.
 */
export async function consumeSendSlot(
  senderId: string,
  senderLimit: number,
  globalLimit: number = config.worker.hourlyLimitGlobal,
  now: number = Date.now(),
): Promise<RateLimitDecision> {
  const windowStart = currentHourWindow(now);
  const ttl = 2 * HOUR_MS; // window + safety margin

  const [allowedRaw, senderCountRaw, globalCountRaw] = (await redis.eval(
    CONSUME_SCRIPT,
    2,
    senderUsageKey(senderId, windowStart),
    globalLimit > 0 ? globalUsageKey(windowStart) : GLOBAL_DISABLED_KEY,
    senderLimit,
    globalLimit,
    ttl,
  )) as [number, number, number];

  const allowed = Number(allowedRaw) === 1;
  const decision: RateLimitDecision = {
    allowed,
    senderCount: Number(senderCountRaw),
    senderLimit,
    globalCount: Number(globalCountRaw),
    globalLimit,
    windowStart,
  };

  if (!allowed) {
    decision.retryAt = await reserveNextWindowSlot(senderId, now);
    logger.info(
      {
        senderId,
        windowStart: new Date(windowStart).toISOString(),
        senderCount: decision.senderCount,
        senderLimit,
        retryAt: new Date(decision.retryAt).toISOString(),
      },
      "Hourly send limit reached – delaying job to next window",
    );
  }

  return decision;
}

/**
 * Reserves a position in the *next* hour window so rate-limited jobs are
 * retried in roughly their original order instead of all hammering the queue
 * at the top of the hour.
 */
async function reserveNextWindowSlot(senderId: string, now: number): Promise<number> {
  const targetWindow = nextHourWindow(now);
  const slotKey = `rl:slot:${senderId}:${targetWindow}`;
  const slot = await redis.incr(slotKey);
  if (slot === 1) {
    await redis.pexpire(slotKey, 2 * HOUR_MS);
  }

  const minDelay = Math.max(1, config.worker.minDelayMs);
  const maxSlots = Math.max(1, Math.floor(HOUR_MS / minDelay));
  const offset = ((slot - 1) % maxSlots) * minDelay;

  // +250ms guard so the job is not retried a hair before the window flips.
  return targetWindow + offset + 250;
}
