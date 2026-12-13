import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { config } from "./config";
import { prisma } from "./db/prisma";
import { redis } from "./db/redis";
import { errorHandler, notFoundHandler } from "./lib/http";
import { bullBoardRouter } from "./queue/dashboard";
import { authRouter } from "./routes/auth";
import { emailsRouter } from "./routes/emails";
import { sendersRouter } from "./routes/senders";
import { slackRouter } from "./routes/slack";

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);

const allowedOrigins = new Set([
  config.frontendUrl,
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
  }),
);

app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

app.get("/health", async (_req, res) => {
  const checks = { database: "down", redis: "down" };

  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.database = "up";
  } catch {
    /* reported below */
  }

  try {
    await redis.ping();
    checks.redis = "up";
  } catch {
    /* reported below */
  }

  const healthy = checks.database === "up" && checks.redis === "up";
  res.status(healthy ? 200 : 503).json({
    status: healthy ? "ok" : "degraded",
    checks,
    env: config.env,
    uptimeSeconds: Math.round(process.uptime()),
  });
});

function bullBoardAuth(req: Request, res: Response, next: NextFunction): void {
  if (!config.bullBoard.enabled) {
    next();
    return;
  }

  const header = req.headers.authorization;
  if (header?.startsWith("Basic ")) {
    const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
    const separator = decoded.indexOf(":");
    const user = decoded.slice(0, separator);
    const password = decoded.slice(separator + 1);
    if (user === config.bullBoard.user && password === config.bullBoard.password) {
      next();
      return;
    }
  }

  res.setHeader("WWW-Authenticate", 'Basic realm="ReachInbox Queue"');
  res.status(401).send("Authentication required");
}

app.use("/admin/queues", bullBoardAuth, bullBoardRouter);

app.use("/api/auth", authRouter);
app.use("/api/senders", sendersRouter);
app.use("/api/emails", emailsRouter);
app.use("/api/slack", slackRouter);

app.use(notFoundHandler);
app.use(errorHandler);

export { app };
