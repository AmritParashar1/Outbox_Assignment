import { Router } from "express";
import { z } from "zod";
import { config } from "../config";
import { prisma } from "../db/prisma";
import { redis } from "../db/redis";
import { ApiError, asyncHandler } from "../lib/http";
import { logger } from "../lib/logger";
import { publicSlack } from "../lib/serializers";
import { randomState } from "../lib/session";
import { requireAuth } from "../middleware/auth";
import {
  disconnectSlack,
  exchangeSlackCode,
  getSlackIntegration,
  sendSlackTestMessage,
  slackAuthorizeUrl,
  upsertSlackIntegration,
} from "../services/slack";

export const slackRouter = Router();

const STATE_TTL_SECONDS = 10 * 60;

function stateKey(state: string): string {
  return `slack:oauth:state:${state}`;
}

slackRouter.get(
  "/status",
  requireAuth,
  asyncHandler(async (req, res) => {
    const integration = await getSlackIntegration(req.user!.id);
    res.json({
      ...publicSlack(integration),
      oauthEnabled: config.slack.enabled,
      scopes: config.slack.scopes,
    });
  }),
);

/** Starts the real Slack OAuth v2 authorize flow. */
slackRouter.get(
  "/install",
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!config.slack.enabled) {
      res.redirect(`${config.frontendUrl}/dashboard/slack?slack=error&reason=not_configured`);
      return;
    }

    const state = randomState();
    await redis.set(stateKey(state), req.user!.id, "EX", STATE_TTL_SECONDS);
    res.redirect(slackAuthorizeUrl(state));
  }),
);

/** Slack redirects here after the user approves the app. */
slackRouter.get(
  "/callback",
  asyncHandler(async (req, res) => {
    const fail = (reason: string) =>
      res.redirect(
        `${config.frontendUrl}/dashboard/slack?slack=error&reason=${encodeURIComponent(reason)}`,
      );

    const code = typeof req.query.code === "string" ? req.query.code : null;
    const state = typeof req.query.state === "string" ? req.query.state : null;
    const error = typeof req.query.error === "string" ? req.query.error : null;

    if (error) return fail(error);
    if (!code || !state) return fail("missing_code_or_state");

    const userId = await redis.getdel(stateKey(state));
    if (!userId) return fail("state_expired");

    try {
      const result = await exchangeSlackCode(code);
      if (!result.ok || !result.access_token) {
        return fail(result.error ?? "oauth_failed");
      }

      await upsertSlackIntegration(userId, {
        teamId: result.team?.id ?? null,
        teamName: result.team?.name ?? "Slack workspace",
        botToken: result.access_token,
        webhookUrl: result.incoming_webhook?.url ?? null,
        channelId: result.incoming_webhook?.channel_id ?? null,
        channelName: result.incoming_webhook?.channel ?? null,
      });

      logger.info(
        { userId, team: result.team?.name, channel: result.incoming_webhook?.channel },
        "Slack integration connected",
      );

      res.redirect(`${config.frontendUrl}/dashboard/slack?slack=connected`);
    } catch (exchangeError) {
      logger.error({ err: exchangeError }, "Slack OAuth exchange failed");
      return fail("exchange_failed");
    }
  }),
);

slackRouter.post(
  "/disconnect",
  requireAuth,
  asyncHandler(async (req, res) => {
    await disconnectSlack(req.user!.id);
    res.json({ ok: true, slack: { connected: false } });
  }),
);

slackRouter.post(
  "/test",
  requireAuth,
  asyncHandler(async (req, res) => {
    const integration = await getSlackIntegration(req.user!.id);
    if (!integration) {
      throw new ApiError(400, "Connect Slack before sending a test notification.");
    }
    const result = await sendSlackTestMessage(req.user!.id);
    if (!result.sent) {
      throw new ApiError(
        502,
        `Slack rejected the test message (${result.reason ?? "unknown error"}). Reconnect Slack and retry.`,
      );
    }
    res.json({ ok: true });
  }),
);

const webhookSchema = z.object({
  webhookUrl: z
    .string()
    .url()
    .refine((value) => value.startsWith("https://hooks.slack.com/"), {
      message: "Expected an incoming webhook URL from hooks.slack.com",
    }),
});

/**
 * Demo-friendly fallback: connect an existing incoming webhook instead of the
 * full OAuth flow. The OAuth flow above remains the primary path.
 */
slackRouter.post(
  "/webhook",
  requireAuth,
  asyncHandler(async (req, res) => {
    const { webhookUrl } = webhookSchema.parse(req.body);
    await upsertSlackIntegration(req.user!.id, {
      teamName: "Custom webhook",
      webhookUrl,
      botToken: null,
      channelId: null,
      channelName: "Incoming webhook",
    });

    const result = await sendSlackTestMessage(req.user!.id);
    if (!result.sent) {
      await prisma.slackIntegration.deleteMany({ where: { userId: req.user!.id } });
      throw new ApiError(502, `Slack webhook test failed (${result.reason ?? "unknown"}).`);
    }

    const integration = await getSlackIntegration(req.user!.id);
    res.json({ ok: true, slack: publicSlack(integration) });
  }),
);
