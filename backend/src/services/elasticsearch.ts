import { Client } from "@elastic/elasticsearch";
import type { Email, Sender } from "@prisma/client";
import { config } from "../config";
import { logger } from "../lib/logger";

const client = new Client({
  node: config.elastic.node,
  auth:
    config.elastic.username && config.elastic.password
      ? { username: config.elastic.username, password: config.elastic.password }
      : undefined,
  requestTimeout: 5_000,
  maxRetries: 1,
});

let available = false;
let lastCheck = 0;

const MAPPINGS = {
  properties: {
    userId: { type: "keyword" },
    senderId: { type: "keyword" },
    senderEmail: { type: "keyword" },
    senderName: { type: "text" },
    to: { type: "text", fields: { keyword: { type: "keyword" } } },
    subject: { type: "text" },
    body: { type: "text" },
    status: { type: "keyword" },
    scheduledAt: { type: "date" },
    sentAt: { type: "date" },
    createdAt: { type: "date" },
  },
} as const;

/**
 * Creates the index if needed. Failure is non-fatal: the app keeps working and
 * search transparently falls back to PostgreSQL.
 */
export async function ensureEmailIndex(): Promise<boolean> {
  if (!config.elastic.enabled) {
    logger.warn("Elasticsearch disabled by config – search will use PostgreSQL");
    return false;
  }

  try {
    const exists = await client.indices.exists({ index: config.elastic.index });
    if (!exists) {
      await client.indices.create({
        index: config.elastic.index,
        mappings: MAPPINGS,
        settings: {
          number_of_shards: 1,
          number_of_replicas: 0,
        },
      });
      logger.info({ index: config.elastic.index }, "Created Elasticsearch index");
    }
    available = true;
    lastCheck = Date.now();
    logger.info({ index: config.elastic.index }, "Elasticsearch ready");
    return true;
  } catch (error) {
    available = false;
    lastCheck = Date.now();
    logger.warn(
      { err: error },
      "Elasticsearch unavailable – email search will fall back to PostgreSQL",
    );
    return false;
  }
}

async function isAvailable(): Promise<boolean> {
  if (!config.elastic.enabled) return false;
  if (available) return true;
  // Re-check at most every 20 seconds so a late-starting ES is picked up.
  if (Date.now() - lastCheck < 20_000) return false;
  lastCheck = Date.now();
  try {
    await client.ping();
    available = true;
    void ensureEmailIndex();
    return true;
  } catch {
    available = false;
    return false;
  }
}

export function elasticsearchEnabled(): boolean {
  return config.elastic.enabled;
}

function toDocument(email: Email & { sender: Sender }) {
  return {
    userId: email.userId,
    senderId: email.senderId,
    senderEmail: email.sender.email,
    senderName: email.sender.name,
    to: email.to,
    subject: email.subject,
    body: email.body.slice(0, 20_000),
    status: email.status,
    scheduledAt: email.scheduledAt.toISOString(),
    sentAt: email.sentAt?.toISOString() ?? null,
    createdAt: email.createdAt.toISOString(),
  };
}

export async function indexEmailDocument(
  email: Email & { sender: Sender },
): Promise<void> {
  if (!(await isAvailable())) return;
  try {
    await client.index({
      index: config.elastic.index,
      id: email.id,
      document: toDocument(email),
      refresh: "wait_for",
    });
  } catch (error) {
    available = false;
    logger.warn({ err: error, emailId: email.id }, "Failed to index email");
  }
}

export async function deleteEmailDocument(emailId: string): Promise<void> {
  if (!(await isAvailable())) return;
  try {
    await client.delete(
      { index: config.elastic.index, id: emailId, refresh: "wait_for" },
      { ignore: [404] },
    );
  } catch (error) {
    logger.warn({ err: error, emailId }, "Failed to delete email document");
  }
}

export interface SearchOptions {
  userId: string;
  query?: string;
  statuses?: string[];
  from?: number;
  size?: number;
  sortField?: "scheduledAt" | "sentAt" | "createdAt";
  sortOrder?: "asc" | "desc";
}

export interface SearchResult {
  ids: string[];
  total: number;
}

/** Returns `null` when Elasticsearch is unavailable so callers can fall back. */
export async function searchEmailIds(
  options: SearchOptions,
): Promise<SearchResult | null> {
  if (!(await isAvailable())) return null;

  const filters: Record<string, unknown>[] = [{ term: { userId: options.userId } }];
  if (options.statuses?.length) {
    filters.push({ terms: { status: options.statuses } });
  }

  const must = options.query?.trim()
    ? [
        {
          multi_match: {
            query: options.query.trim(),
            fields: ["to^3", "subject^3", "body", "senderEmail^2"],
            fuzziness: "AUTO",
          },
        },
      ]
    : [{ match_all: {} }];

  try {
    const response = await client.search({
      index: config.elastic.index,
      from: options.from ?? 0,
      size: options.size ?? 20,
      query: { bool: { filter: filters, must } },
      sort: [
        {
          [options.sortField ?? "scheduledAt"]: {
            order: options.sortOrder ?? "desc",
          },
        },
        { createdAt: { order: "desc" } },
      ],
      track_total_hits: true,
      _source: false,
    });

    const hits = response.hits.hits ?? [];
    const total =
      typeof response.hits.total === "number"
        ? response.hits.total
        : (response.hits.total?.value ?? hits.length);

    return {
      ids: hits.map((hit) => String(hit._id)),
      total,
    };
  } catch (error) {
    available = false;
    logger.warn({ err: error }, "Elasticsearch query failed – falling back to DB");
    return null;
  }
}

export async function closeElasticsearch(): Promise<void> {
  await client.close().catch(() => undefined);
}
