import { Router, type Response } from "express";
import { z } from "zod";
import { config } from "../config";
import { prisma } from "../db/prisma";
import { redis } from "../db/redis";
import { ApiError, asyncHandler } from "../lib/http";
import { logger } from "../lib/logger";
import { hashPassword, verifyPassword } from "../lib/password";
import { publicSlack } from "../lib/serializers";
import {
  GOOGLE_STATE_COOKIE,
  SESSION_COOKIE,
  randomState,
  sessionCookieOptions,
  signSession,
  type SessionUser,
} from "../lib/session";
import { requireAuth } from "../middleware/auth";

export const authRouter = Router();

function issueSession(
  res: Response,
  user: { id: string; email: string; name: string; avatarUrl: string | null },
): void {
  const token = signSession({
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl,
  });
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions());
}

function sessionUser(user: {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}): SessionUser {
  return { id: user.id, email: user.email, name: user.name, avatarUrl: user.avatarUrl };
}

function googleAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: config.google.clientId ?? "",
    redirect_uri: config.google.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "offline",
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

authRouter.get("/config", (_req, res) => {
  res.json({
    googleEnabled: config.google.enabled,
    devLoginEnabled: config.devLoginEnabled,
    slackEnabled: config.slack.enabled,
    ...(config.devLoginEnabled
      ? {
          demoEmail: config.demoUserEmail,
          demoPassword: config.demoUserPassword,
        }
      : {}),
  });
});

authRouter.get("/google", (req, res) => {
  if (!config.google.enabled) {
    res.redirect(`${config.frontendUrl}/login?error=google_not_configured`);
    return;
  }

  const state = randomState();
  res.cookie(GOOGLE_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.isProduction,
    path: "/api/auth/google",
    maxAge: 10 * 60 * 1000,
  });
  res.redirect(googleAuthUrl(state));
});

interface GoogleTokenResponse {
  access_token?: string;
  id_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleProfile {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

async function exchangeGoogleCode(code: string): Promise<string> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.google.clientId ?? "",
      client_secret: config.google.clientSecret ?? "",
      redirect_uri: config.google.redirectUri,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(10_000),
  });

  const data = (await response.json()) as GoogleTokenResponse;
  if (!response.ok || !data.access_token) {
    throw new ApiError(
      502,
      `Google token exchange failed: ${data.error_description ?? data.error ?? response.statusText}`,
    );
  }
  return data.access_token;
}

authRouter.get(
  "/google/callback",
  asyncHandler(async (req, res) => {
    const fail = (reason: string) =>
      res.redirect(`${config.frontendUrl}/login?error=${encodeURIComponent(reason)}`);

    const code = typeof req.query.code === "string" ? req.query.code : null;
    const state = typeof req.query.state === "string" ? req.query.state : null;
    const expectedState = req.cookies?.[GOOGLE_STATE_COOKIE];

    res.clearCookie(GOOGLE_STATE_COOKIE, { path: "/api/auth/google" });

    if (!config.google.enabled) return fail("google_not_configured");
    if (!code) return fail("google_missing_code");
    if (!state || !expectedState || state !== expectedState) {
      return fail("google_state_mismatch");
    }

    try {
      const accessToken = await exchangeGoogleCode(code);
      const profileResponse = await fetch(
        "https://www.googleapis.com/oauth2/v3/userinfo",
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(8_000),
        },
      );
      if (!profileResponse.ok) return fail("google_profile_failed");

      const profile = (await profileResponse.json()) as GoogleProfile;
      if (!profile.email) return fail("google_email_missing");

      const email = profile.email.toLowerCase();
      const name = profile.name?.trim() || email.split("@")[0] || "ReachInbox user";
      const avatarUrl = profile.picture ?? null;

      const existing = await prisma.user.findUnique({ where: { email } });
      const user = existing
        ? await prisma.user.update({
            where: { email },
            data: {
              googleId: profile.sub ?? existing.googleId,
              name,
              avatarUrl,
            },
          })
        : await prisma.user.create({
            data: {
              email,
              name,
              avatarUrl,
              googleId: profile.sub ?? null,
            },
          });

      const token = signSession({
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
      });

      res.cookie(SESSION_COOKIE, token, sessionCookieOptions());
      logger.info({ userId: user.id, email: user.email }, "Google login successful");
      res.redirect(`${config.frontendUrl}/dashboard?login=success`);
    } catch (error) {
      logger.error({ err: error }, "Google OAuth callback failed");
      return fail("google_oauth_failed");
    }
  }),
);

const devLoginSchema = z.object({
  email: z.string().email(),
  name: z.string().trim().min(1).max(80).optional(),
});

const credentialsSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Enter a valid email address")
    .transform((value) => value.toLowerCase()),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  name: z.string().trim().min(1).max(80).optional(),
});

const LOGIN_ATTEMPT_LIMIT = 10;
const LOGIN_ATTEMPT_WINDOW_SECONDS = 15 * 60;

function loginAttemptKey(email: string): string {
  return `auth:fail:${email}`;
}

async function isLoginThrottled(email: string): Promise<boolean> {
  try {
    const count = Number.parseInt((await redis.get(loginAttemptKey(email))) ?? "0", 10);
    return Number.isFinite(count) && count >= LOGIN_ATTEMPT_LIMIT;
  } catch {
    return false;
  }
}

async function recordLoginFailure(email: string): Promise<void> {
  try {
    const key = loginAttemptKey(email);
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, LOGIN_ATTEMPT_WINDOW_SECONDS);
  } catch {
    /* best effort */
  }
}

async function clearLoginFailures(email: string): Promise<void> {
  try {
    await redis.del(loginAttemptKey(email));
  } catch {
    /* best effort */
  }
}

/** Email + password login (matches the Figma login screen). */
authRouter.post(
  "/login",
  asyncHandler(async (req, res) => {
    const input = credentialsSchema.parse(req.body);

    if (await isLoginThrottled(input.email)) {
      throw new ApiError(
        429,
        "Too many failed login attempts. Please wait 15 minutes and try again.",
      );
    }

    const user = await prisma.user.findUnique({ where: { email: input.email } });
    if (!user || !verifyPassword(input.password, user.passwordHash)) {
      await recordLoginFailure(input.email);
      throw new ApiError(401, "Invalid email or password.");
    }

    await clearLoginFailures(input.email);
    issueSession(res, user);
    res.json({ user: sessionUser(user) });
  }),
);

/** Email + password sign-up. Google-created accounts keep using Google. */
authRouter.post(
  "/register",
  asyncHandler(async (req, res) => {
    const input = credentialsSchema.parse(req.body);

    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw new ApiError(
        409,
        existing.googleId
          ? "This email already has an account. Please sign in with Google."
          : "An account with this email already exists. Please log in instead.",
      );
    }

    const user = await prisma.user.create({
      data: {
        email: input.email,
        name: input.name ?? input.email.split("@")[0] ?? "ReachInbox user",
        passwordHash: hashPassword(input.password),
      },
    });

    issueSession(res, user);
    logger.info({ userId: user.id, email: user.email }, "Email account registered");
    res.status(201).json({ user: sessionUser(user) });
  }),
);

/**
 * Development-only passwordless login so the project can be demoed without
 * Google credentials. Disable with ENABLE_DEV_LOGIN=false.
 */
authRouter.post(
  "/dev",
  asyncHandler(async (req, res) => {
    if (!config.devLoginEnabled) {
      throw new ApiError(403, "Dev login is disabled. Set ENABLE_DEV_LOGIN=true to enable it.");
    }

    const input = devLoginSchema.parse(req.body);
    const email = input.email.toLowerCase();

    const user = await prisma.user.upsert({
      where: { email },
      update: { name: input.name ?? undefined },
      create: {
        email,
        name: input.name ?? email.split("@")[0] ?? "ReachInbox user",
      },
    });

    const token = signSession({
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
    });
    res.cookie(SESSION_COOKIE, token, sessionCookieOptions());
    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
      },
    });
  }),
);

authRouter.post("/logout", (_req, res) => {
  res.clearCookie(SESSION_COOKIE, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: config.isProduction,
  });
  res.json({ ok: true });
});

authRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      include: { slack: true },
    });

    if (!user) {
      res.clearCookie(SESSION_COOKIE, { path: "/" });
      throw new ApiError(401, "Session user no longer exists.");
    }

    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
      },
      slack: publicSlack(user.slack),
      googleEnabled: config.google.enabled,
      devLoginEnabled: config.devLoginEnabled,
      slackOAuthEnabled: config.slack.enabled,
    });
  }),
);
