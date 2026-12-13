import type { SlackIntegration } from "@prisma/client";
import { config } from "../config";
import { prisma } from "../db/prisma";
import { redis } from "../db/redis";
import { logger } from "../lib/logger";
import { HOUR_MS, windowLabel } from "../lib/time";

const INVALID_TOKEN_ERRORS = new Set([
  "invalid_auth",
  "token_revoked",
  "token_expired",
  "account_inactive",
  "not_authed",
]);

interface SlackOauthResponse {
  ok: boolean;
  error?: string;
  access_token?: string;
  team?: { id?: string; name?: string };
  incoming_webhook?: {
    url?: string;
    channel?: string;
    channel_id?: string;
  };
}

export function slackAuthorizeUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: config.slack.clientId ?? "",
    scope: config.slack.scopes,
    redirect_uri: config.slack.redirectUri,
    state,
  });
  return `https://slack.com/oauth/v2/authorize?${params.toString()}`;
}

export async function exchangeSlackCode(
  code: string,
): Promise<SlackOauthResponse> {
  const body = new URLSearchParams({
    client_id: config.slack.clientId ?? "",
    client_secret: config.slack.clientSecret ?? "",
    code,
    redirect_uri: config.slack.redirectUri,
  });

  const response = await fetch("https://slack.com/api/oauth.v2.access", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(10_000),
  });

  return (await response.json()) as SlackOauthResponse;
}

export async function upsertSlackIntegration(
  userId: string,
  data: {
    teamId?: string | null;
    teamName?: string | null;
    botToken?: string | null;
    webhookUrl?: string | null;
    channelId?: string | null;
    channelName?: string | null;
  },
): Promise<SlackIntegration> {
  return prisma.slackIntegration.upsert({
    where: { userId },
    update: data,
    create: { userId, ...data },
  });
}

export async function getSlackIntegration(
  userId: string,
): Promise<SlackIntegration | null> {
  return prisma.slackIntegration.findUnique({ where: { userId } });
}

export async function disconnectSlack(userId: string): Promise<void> {
  await prisma.slackIntegration.deleteMany({ where: { userId } });
}

interface SlackMessage {
  text: string;
  blocks?: unknown[];
}

interface PostResult {
  sent: boolean;
  reason?: string;
}

async function invalidateIntegration(userId: string, reason: string): Promise<void> {
  logger.warn({ userId, reason }, "Slack integration is no longer valid – disconnecting");
  await prisma.slackIntegration.deleteMany({ where: { userId } });
}

async function resolveChannel(botToken: string): Promise<{ id: string; name: string } | null> {
  if (config.slack.defaultChannel) {
    return { id: config.slack.defaultChannel, name: config.slack.defaultChannel };
  }

  try {
    const response = await fetch(
      "https://slack.com/api/conversations.list?limit=200&exclude_archived=true&types=public_channel,private_channel",
      {
        headers: { Authorization: `Bearer ${botToken}` },
        signal: AbortSignal.timeout(8_000),
      },
    );
    const data = (await response.json()) as {
      ok: boolean;
      channels?: Array<{ id: string; name: string; is_member?: boolean }>;
    };
    if (!data.ok || !data.channels?.length) return null;
    const member = data.channels.find((channel) => channel.is_member) ?? data.channels[0];
    return member ? { id: member.id, name: member.name } : null;
  } catch (error) {
    logger.warn({ err: error }, "Slack conversations.list failed");
    return null;
  }
}

/**
 * Sends a message using the stored integration: incoming webhook when present,
 * otherwise chat.postMessage with the bot token.
 */
export async function postSlackMessage(
  userId: string,
  message: SlackMessage,
): Promise<PostResult> {
  const integration = await getSlackIntegration(userId);
  if (!integration) return { sent: false, reason: "not_connected" };

  if (integration.webhookUrl) {
    try {
      const response = await fetch(integration.webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) {
        const text = await response.text();
        logger.warn({ userId, status: response.status, text }, "Slack webhook failed");
        if (response.status === 404 || response.status === 410) {
          await invalidateIntegration(userId, "webhook_revoked");
        }
        return { sent: false, reason: `webhook_${response.status}` };
      }
      return { sent: true };
    } catch (error) {
      logger.warn({ err: error, userId }, "Slack webhook request failed");
      return { sent: false, reason: "network_error" };
    }
  }

  if (!integration.botToken) return { sent: false, reason: "no_token" };

  const channel =
    integration.channelId && integration.channelId.length > 0
      ? { id: integration.channelId, name: integration.channelName ?? integration.channelId }
      : await resolveChannel(integration.botToken);

  if (!channel) {
    logger.warn({ userId }, "No Slack channel available for bot token");
    return { sent: false, reason: "no_channel" };
  }

  try {
    const response = await fetch("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${integration.botToken}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify({
        channel: channel.id,
        text: message.text,
        blocks: message.blocks,
        unfurl_links: false,
      }),
      signal: AbortSignal.timeout(8_000),
    });
    const data = (await response.json()) as { ok: boolean; error?: string };
    if (!data.ok) {
      logger.warn({ userId, error: data.error }, "Slack chat.postMessage failed");
      if (data.error && INVALID_TOKEN_ERRORS.has(data.error)) {
        await invalidateIntegration(userId, data.error);
      }
      return { sent: false, reason: data.error ?? "slack_error" };
    }
    return { sent: true };
  } catch (error) {
    logger.warn({ err: error, userId }, "Slack chat.postMessage request failed");
    return { sent: false, reason: "network_error" };
  }
}

/**
 * Fires the "hourly limit reached" Slack notification at most once per
 * sender + hour window (Redis `SET NX` guard shared by all workers).
 */
export async function notifyRateLimitHit(params: {
  userId: string;
  senderId: string;
  senderEmail: string;
  senderName: string;
  windowStart: number;
  limit: number;
}): Promise<void> {
  // Check the connection first: if the user hasn't connected Slack yet, don't
  // burn the once-per-window guard, so connecting later in the same window
  // starts notifying immediately.
  const integration = await getSlackIntegration(params.userId);
  if (!integration) {
    logger.info(
      { senderId: params.senderId },
      "Rate limit hit but Slack is not connected – skipping notification",
    );
    return;
  }

  const guardKey = `slack:notify:${params.senderId}:${params.windowStart}`;
  const firstHit = await redis.set(guardKey, "1", "PX", HOUR_MS + 60_000, "NX");
  if (firstHit !== "OK") return;

  const window = windowLabel(params.windowStart);
  const text = `Hourly email limit reached for ${params.senderEmail} (${params.limit}/hour). Queued emails will resume in the next window (${window}).`;

  const result = await postSlackMessage(params.userId, {
    text,
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: "🚦 Hourly email limit reached", emoji: true },
      },
      {
        type: "section",
        fields: [
          { type: "mrkdwn", text: `*Sender*\n${params.senderName} (${params.senderEmail})` },
          { type: "mrkdwn", text: `*Limit*\n${params.limit} emails / hour` },
          { type: "mrkdwn", text: `*Window*\n${window}` },
          { type: "mrkdwn", text: `*Status*\nOver limit – jobs delayed to next window` },
        ],
      },
      {
        type: "context",
        elements: [
          {
            type: "mrkdwn",
            text: "Sent automatically by the ReachInbox scheduler • no emails were dropped.",
          },
        ],
      },
    ],
  });

  if (result.sent) {
    logger.info(
      { senderId: params.senderId, window },
      "Slack rate-limit notification delivered",
    );
  } else {
    logger.warn(
      { senderId: params.senderId, reason: result.reason },
      "Slack rate-limit notification failed",
    );
  }
}

export async function sendSlackTestMessage(userId: string): Promise<PostResult> {
  return postSlackMessage(userId, {
    text: "✅ ReachInbox scheduler is connected to Slack. Rate-limit alerts will appear here.",
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: "✅ Slack connected", emoji: true },
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: "This workspace will now receive a message whenever a sender hits its hourly email limit.",
        },
      },
    ],
  });
}
