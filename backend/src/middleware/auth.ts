import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../lib/http";
import {
  SESSION_COOKIE,
  verifySessionToken,
  type SessionUser,
} from "../lib/session";

function tokenFromRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.slice("Bearer ".length).trim();
  }
  const cookieToken = req.cookies?.[SESSION_COOKIE];
  return typeof cookieToken === "string" && cookieToken.length > 0 ? cookieToken : null;
}

export function getSessionUser(req: Request): SessionUser | null {
  const token = tokenFromRequest(req);
  if (!token) return null;
  return verifySessionToken(token);
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const user = getSessionUser(req);
  if (!user) {
    next(new ApiError(401, "Not authenticated. Please sign in."));
    return;
  }
  req.user = user;
  next();
}
