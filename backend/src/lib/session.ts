import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { config } from "../config";

export const SESSION_COOKIE = "reachinbox_token";
export const GOOGLE_STATE_COOKIE = "reachinbox_google_state";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
}

export function signSession(user: SessionUser): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl ?? null,
    },
    config.jwt.secret,
    { expiresIn: config.jwt.expiresInDays * 24 * 60 * 60 },
  );
}

export function verifySessionToken(token: string): SessionUser | null {
  try {
    const payload = jwt.verify(token, config.jwt.secret);
    if (typeof payload === "string" || !payload.sub) return null;
    return {
      id: String(payload.sub),
      email: String((payload as jwt.JwtPayload).email ?? ""),
      name: String((payload as jwt.JwtPayload).name ?? ""),
      avatarUrl: (payload as jwt.JwtPayload).avatarUrl
        ? String((payload as jwt.JwtPayload).avatarUrl)
        : null,
    };
  } catch {
    return null;
  }
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    // Production may be split across Vercel (frontend) and Railway/Render
    // (backend), which are cross-site. SameSite=None + Secure is required for
    // credentialed cross-origin API calls; local development stays on Lax.
    sameSite: config.isProduction ? ("none" as const) : ("lax" as const),
    secure: config.isProduction,
    path: "/",
    maxAge: config.jwt.expiresInDays * 24 * 60 * 60 * 1000,
  };
}

export function randomState(): string {
  return crypto.randomBytes(24).toString("hex");
}
