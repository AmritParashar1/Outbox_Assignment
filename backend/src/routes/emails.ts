import { EmailStatus } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { config } from "../config";
import { prisma } from "../db/prisma";
import { ApiError, asyncHandler } from "../lib/http";
import { publicEmail } from "../lib/serializers";
import { HOUR_MS, currentHourWindow } from "../lib/time";
import { requireAuth } from "../middleware/auth";
import { emailQueue, enqueueEmail, removeEmailJob } from "../queue/queue";
import { syncEmailToSearchIndex } from "../services/search-index";
import { searchEmailIds } from "../services/elasticsearch";
import { readGlobalUsage, readSenderUsage } from "../services/rate-limiter";

export const emailsRouter = Router();
emailsRouter.use(requireAuth);

type View = "scheduled" | "sent" | "failed" | "cancelled" | "all";

const VIEW_STATUSES: Record<View, EmailStatus[]> = {
  scheduled: [EmailStatus.SCHEDULED, EmailStatus.RESCHEDULED, EmailStatus.PROCESSING],
  sent: [EmailStatus.SENT],
  failed: [EmailStatus.FAILED],
  cancelled: [EmailStatus.CANCELLED],
  all: [],
};

function parseView(value: unknown): View {
  const view = typeof value === "string" ? value : "scheduled";
  return (Object.keys(VIEW_STATUSES) as View[]).includes(view as View)
    ? (view as View)
    : "scheduled";
}

const createEmailSchema = z.object({
  senderId: z.string().uuid("A valid sender is required"),
  to: z.string().trim().email("Recipient must be a valid email address"),
  subject: z.string().trim().min(1, "Subject is required").max(300),
  body: z.string().trim().min(1, "Email body is required").max(200_000),
  scheduledAt: z.coerce.date(),
  idempotencyKey: z.string().trim().min(1).max(200).optional(),
});

/**
 * Schedules an email: persists it in PostgreSQL and adds a BullMQ *delayed*
 * job. No polling, no cron – the delay lives in Redis and survives restarts.
 */
emailsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const input = createEmailSchema.parse(req.body);
    const userId = req.user!.id;

    const sender = await prisma.sender.findFirst({
      where: { id: input.senderId, userId },
    });
    if (!sender) throw new ApiError(404, "Sender not found");

    if (input.idempotencyKey) {
      const existing = await prisma.email.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: { sender: true },
      });
      if (existing) {
        if (existing.userId !== userId) {
          throw new ApiError(409, "Idempotency key already used.");
        }
        res.status(200).json({
          email: publicEmail(existing),
          deduplicated: true,
          message: "This email was already scheduled with the same idempotency key.",
        });
        return;
      }
    }

    const now = new Date();
    const scheduledAt = input.scheduledAt.getTime() < now.getTime() ? now : input.scheduledAt;

    const email = await prisma.email.create({
      data: {
        userId,
        senderId: sender.id,
        to: input.to,
        subject: input.subject,
        body: input.body,
        scheduledAt,
        idempotencyKey: input.idempotencyKey ?? null,
        status: EmailStatus.SCHEDULED,
      },
      include: { sender: true },
    });

    try {
      const { jobId, delayMs } = await enqueueEmail(email);

      await syncEmailToSearchIndex(email.id);

      res.status(201).json({
        email: publicEmail(email),
        job: { id: jobId, delayMs },
        message:
          delayMs > 0
            ? `Email scheduled for ${scheduledAt.toISOString()}`
            : "Email queued for immediate delivery",
      });
    } catch (error) {
      await prisma.email.update({
        where: { id: email.id },
        data: {
          status: EmailStatus.FAILED,
          lastError: error instanceof Error ? error.message : "Failed to enqueue job",
        },
      });
      await syncEmailToSearchIndex(email.id);
      throw new ApiError(502, "Email was stored but could not be added to the queue.");
    }
  }),
);

/** Paginated, searchable list. Uses Elasticsearch for full-text search. */
emailsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;
    const view = parseView(req.query.view);
    const statuses = VIEW_STATUSES[view];
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(String(req.query.limit ?? "10"), 10) || 10),
    );
    const skip = (page - 1) * limit;

    let source: "postgres" | "elasticsearch" = "postgres";
    let items: Array<ReturnType<typeof publicEmail>> = [];
    let total = 0;

    if (q.length > 0) {
      const search = await searchEmailIds({
        userId,
        query: q,
        statuses,
        from: skip,
        size: limit,
        sortField: view === "scheduled" ? "scheduledAt" : "createdAt",
        sortOrder: view === "scheduled" ? "asc" : "desc",
      });

      if (search) {
        source = "elasticsearch";
        total = search.total;
        if (search.ids.length > 0) {
          const rows = await prisma.email.findMany({
            where: { id: { in: search.ids }, userId },
            include: { sender: true },
          });
          const order = new Map(search.ids.map((id, index) => [id, index]));
          rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
          items = rows.map(publicEmail);
        }
      }
    }

    if (source === "postgres") {
      const where = {
        userId,
        ...(statuses.length > 0 ? { status: { in: statuses } } : {}),
        ...(q.length > 0
          ? {
              OR: [
                { to: { contains: q, mode: "insensitive" as const } },
                { subject: { contains: q, mode: "insensitive" as const } },
                { body: { contains: q, mode: "insensitive" as const } },
              ],
            }
          : {}),
      };

      const orderBy =
        view === "scheduled"
          ? [{ scheduledAt: "asc" as const }, { seq: "asc" as const }]
          : [{ createdAt: "desc" as const }];

      [total, items] = await Promise.all([
        prisma.email.count({ where }),
        prisma.email
          .findMany({
            where,
            include: { sender: true },
            orderBy,
            skip,
            take: limit,
          })
          .then((rows) => rows.map(publicEmail)),
      ]);
    }

    res.json({
      items,
      total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
      source,
      view,
    });
  }),
);

/** Dashboard counters + live per-sender hourly usage (read from Redis). */
emailsRouter.get(
  "/stats",
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;
    const windowStart = currentHourWindow();

    const [grouped, sentLast24h, senders, queueCounts] = await Promise.all([
      prisma.email.groupBy({
        by: ["status"],
        where: { userId },
        _count: { _all: true },
      }),
      prisma.email.count({
        where: { userId, sentAt: { gte: new Date(Date.now() - 24 * HOUR_MS) } },
      }),
      prisma.sender.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
      emailQueue.getJobCounts("waiting", "delayed", "active", "completed", "failed"),
    ]);

    const counts: Record<EmailStatus, number> = {
      SCHEDULED: 0,
      RESCHEDULED: 0,
      PROCESSING: 0,
      SENT: 0,
      FAILED: 0,
      CANCELLED: 0,
    };
    for (const row of grouped) {
      counts[row.status] = row._count._all;
    }

    const senderUsage = await Promise.all(
      senders.map(async (sender) => {
        const limit = sender.hourlyLimit ?? config.worker.hourlyLimitPerSender;
        const used = await readSenderUsage(sender.id, windowStart);
        return {
          id: sender.id,
          name: sender.name,
          email: sender.email,
          limit,
          used,
          remaining: Math.max(0, limit - used),
          resetAt: new Date(windowStart + HOUR_MS),
        };
      }),
    );

    const globalUsed = await readGlobalUsage(windowStart);

    res.json({
      counts,
      summary: {
        scheduled: counts.SCHEDULED + counts.RESCHEDULED + counts.PROCESSING,
        sent: counts.SENT,
        failed: counts.FAILED,
        cancelled: counts.CANCELLED,
      },
      sentLast24h,
      senders: senderUsage,
      global: {
        limit: config.worker.hourlyLimitGlobal,
        used: globalUsed,
        remaining:
          config.worker.hourlyLimitGlobal > 0
            ? Math.max(0, config.worker.hourlyLimitGlobal - globalUsed)
            : null,
      },
      queue: queueCounts,
      windowStart: new Date(windowStart),
      windowEnd: new Date(windowStart + HOUR_MS),
      config: {
        concurrency: config.worker.concurrency,
        minDelayMs: config.worker.minDelayMs,
        hourlyLimitPerSender: config.worker.hourlyLimitPerSender,
      },
    });
  }),
);

emailsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const email = await prisma.email.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
      include: { sender: true },
    });
    if (!email) throw new ApiError(404, "Email not found");
    res.json({ email: publicEmail(email) });
  }),
);

/** Cancels a pending email: DB status + removal of the delayed BullMQ job. */
emailsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;
    const email = await prisma.email.findFirst({
      where: { id: req.params.id, userId },
      include: { sender: true },
    });
    if (!email) throw new ApiError(404, "Email not found");

    if (email.status === EmailStatus.SENT) {
      throw new ApiError(409, "Sent emails cannot be cancelled.");
    }
    if (email.status === EmailStatus.CANCELLED) {
      res.json({ email: publicEmail(email), message: "Email was already cancelled." });
      return;
    }

    const updated = await prisma.email.update({
      where: { id: email.id },
      data: {
        status: EmailStatus.CANCELLED,
        nextAttemptAt: null,
        lastError: null,
      },
      include: { sender: true },
    });

    await removeEmailJob(email.id);
    await syncEmailToSearchIndex(email.id);

    res.json({ email: publicEmail(updated), message: "Email cancelled." });
  }),
);
