import { prisma } from "../db/prisma";
import { logger } from "../lib/logger";
import { indexEmailDocument } from "./elasticsearch";

/**
 * Re-reads an email and pushes its current state into Elasticsearch.
 * Best-effort: never throws, never blocks the caller's critical path.
 */
export async function syncEmailToSearchIndex(emailId: string): Promise<void> {
  try {
    const email = await prisma.email.findUnique({
      where: { id: emailId },
      include: { sender: true },
    });
    if (!email) return;
    await indexEmailDocument(email);
  } catch (error) {
    logger.warn({ err: error, emailId }, "Search index sync failed");
  }
}
