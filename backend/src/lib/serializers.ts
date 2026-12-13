import type { Email, Sender, SlackIntegration } from "@prisma/client";

export function publicSender(sender: Sender) {
  return {
    id: sender.id,
    name: sender.name,
    email: sender.email,
    hourlyLimit: sender.hourlyLimit,
    createdAt: sender.createdAt,
  };
}

export function publicEmail(email: Email & { sender?: Sender | null }) {
  return {
    id: email.id,
    seq: email.seq,
    to: email.to,
    subject: email.subject,
    body: email.body,
    status: email.status,
    scheduledAt: email.scheduledAt,
    sentAt: email.sentAt,
    nextAttemptAt: email.nextAttemptAt,
    attempts: email.attempts,
    lastError: email.lastError,
    previewUrl: email.previewUrl,
    messageId: email.messageId,
    createdAt: email.createdAt,
    sender: email.sender
      ? { id: email.sender.id, name: email.sender.name, email: email.sender.email }
      : null,
  };
}

export function publicSlack(slack: SlackIntegration | null) {
  if (!slack) return { connected: false, teamName: null, channelName: null, method: null };
  return {
    connected: true,
    teamName: slack.teamName,
    channelName: slack.channelName,
    method: slack.webhookUrl ? "webhook" : "bot_token",
  };
}
