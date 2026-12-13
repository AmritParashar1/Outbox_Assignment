import nodemailer, { type Transporter } from "nodemailer";
import type { Sender } from "@prisma/client";
import { logger } from "../lib/logger";

export interface OutgoingEmail {
  to: string;
  subject: string;
  body: string;
}

export interface SendResult {
  messageId: string;
  previewUrl: string | null;
  accepted: string[];
}

const transports = new Map<string, Transporter>();

function transportKey(sender: Sender): string {
  return `${sender.smtpHost}:${sender.smtpPort}:${sender.smtpUser}`;
}

function getTransport(sender: Sender): Transporter {
  const key = transportKey(sender);
  const existing = transports.get(key);
  if (existing) return existing;

  const transport = nodemailer.createTransport({
    host: sender.smtpHost,
    port: sender.smtpPort,
    secure: sender.smtpSecure,
    auth: { user: sender.smtpUser, pass: sender.smtpPass },
    pool: true,
    maxConnections: 3,
    maxMessages: 100,
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });

  transports.set(key, transport);
  return transport;
}

const HTML_HINT = /<([a-z][\w-]*)(\s[^>]*)?>/i;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Turns plain text into a minimal, readable HTML email; passes HTML through. */
export function renderEmailHtml(body: string): string {
  if (HTML_HINT.test(body)) return body;
  return `<div style="font-family:Inter,Segoe UI,Arial,sans-serif;font-size:14px;line-height:1.65;color:#0f172a">${escapeHtml(
    body,
  ).replace(/\n/g, "<br/>")}</div>`;
}

function renderEmailText(body: string): string {
  return body
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function sendEmailViaSmtp(
  sender: Sender,
  email: OutgoingEmail,
): Promise<SendResult> {
  const transport = getTransport(sender);

  const info = await transport.sendMail({
    from: `"${sender.name}" <${sender.email}>`,
    to: email.to,
    subject: email.subject,
    html: renderEmailHtml(email.body),
    text: renderEmailText(email.body),
  });

  let previewUrl: string | null = null;
  try {
    previewUrl = nodemailer.getTestMessageUrl(info) || null;
  } catch {
    previewUrl = null;
  }

  logger.debug(
    { senderId: sender.id, messageId: info.messageId, previewUrl },
    "SMTP send finished",
  );

  return {
    messageId: info.messageId,
    previewUrl,
    accepted: Array.isArray(info.accepted) ? info.accepted.map(String) : [],
  };
}

export async function closeTransports(): Promise<void> {
  for (const transport of transports.values()) {
    try {
      transport.close();
    } catch {
      /* ignore */
    }
  }
  transports.clear();
}
