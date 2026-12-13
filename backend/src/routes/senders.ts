import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma";
import { ApiError, asyncHandler } from "../lib/http";
import { publicSender } from "../lib/serializers";
import { requireAuth } from "../middleware/auth";
import { createEtherealSender } from "../services/senders";

export const sendersRouter = Router();
sendersRouter.use(requireAuth);

sendersRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const senders = await prisma.sender.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "asc" },
    });
    res.json({ senders: senders.map(publicSender) });
  }),
);

const createSenderSchema = z.object({
  name: z.string().trim().max(80).optional(),
  hourlyLimit: z.coerce.number().int().min(1).max(100_000).optional(),
});

/**
 * Creates a real Ethereal Email account and registers it as a sender for the
 * current user. Each sender gets its own SMTP credentials.
 */
sendersRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const input = createSenderSchema.parse(req.body ?? {});

    try {
      const sender = await createEtherealSender({
        userId: req.user!.id,
        name: input.name,
        hourlyLimit: input.hourlyLimit ?? null,
      });
      res.status(201).json({ sender: publicSender(sender) });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown SMTP error";
      throw new ApiError(
        502,
        `Could not provision an Ethereal SMTP account (${message}). Check your internet connection and retry.`,
      );
    }
  }),
);

sendersRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const sender = await prisma.sender.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!sender) throw new ApiError(404, "Sender not found");

    const emailCount = await prisma.email.count({ where: { senderId: sender.id } });
    if (emailCount > 0) {
      throw new ApiError(
        409,
        "This sender has email history and cannot be deleted. Create a new sender instead.",
      );
    }

    await prisma.sender.delete({ where: { id: sender.id } });
    res.status(204).end();
  }),
);
