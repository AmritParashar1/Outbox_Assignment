import nodemailer from "nodemailer";
import type { Sender } from "@prisma/client";
import { prisma } from "../db/prisma";
import { logger } from "../lib/logger";

export interface NewSenderInput {
  userId: string;
  name?: string;
  hourlyLimit?: number | null;
}

/**
 * Creates a real Ethereal Email account (fake SMTP used for testing) and
 * stores its credentials. Every sender therefore has its own SMTP identity,
 * which is what the multiple-sender requirement is about.
 */
export async function createEtherealSender(input: NewSenderInput): Promise<Sender> {
  const account = await nodemailer.createTestAccount();
  const email = account.user;
  const displayName = input.name?.trim() || email.split("@")[0] || "ReachInbox Sender";

  const sender = await prisma.sender.create({
    data: {
      userId: input.userId,
      name: displayName,
      email,
      smtpHost: account.smtp.host,
      smtpPort: account.smtp.port,
      smtpSecure: account.smtp.secure,
      smtpUser: account.user,
      smtpPass: account.pass,
      hourlyLimit: input.hourlyLimit ?? null,
    },
  });

  logger.info({ senderId: sender.id, email: sender.email }, "Created Ethereal sender");
  return sender;
}
