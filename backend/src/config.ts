import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

// Load `.env` from the backend directory or the repo root, whichever exists.
// (npm workspaces run scripts with the workspace as cwd.)
const envFiles = [
  process.env.ENV_FILE,
  path.resolve(process.cwd(), ".env"),
  path.resolve(process.cwd(), "../.env"),
].filter((file): file is string => Boolean(file));

for (const file of envFiles) {
  if (fs.existsSync(file)) {
    dotenv.config({ path: file });
    break;
  }
}

const boolFromEnv = (defaultValue: boolean) =>
  z.preprocess((value) => {
    if (value === undefined || value === "") return defaultValue;
    if (typeof value === "boolean") return value;
    return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
  }, z.boolean());

const optionalString = z
  .string()
  .optional()
  .transform((value) => (value && value.trim().length > 0 ? value.trim() : undefined));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  BACKEND_URL: z.string().url().default("http://localhost:4000"),
  FRONTEND_URL: z.string().url().default("http://localhost:3000"),

  DATABASE_URL: z
    .string()
    .default("postgresql://postgres:postgres@localhost:5432/reachinbox?schema=public"),
  REDIS_URL: z.string().default("redis://localhost:6379"),

  JWT_SECRET: z.string().min(16).default("dev-only-secret-change-me-please-1234"),
  JWT_EXPIRES_IN_DAYS: z.coerce.number().int().positive().default(7),
  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  GOOGLE_REDIRECT_URI: optionalString,
  ENABLE_DEV_LOGIN: boolFromEnv(true),

  QUEUE_NAME: z.string().default("email-jobs"),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(5),
  MAX_JOB_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  MIN_DELAY_BETWEEN_EMAILS_MS: z.coerce.number().int().min(0).default(2000),
  MAX_EMAILS_PER_HOUR_PER_SENDER: z.coerce.number().int().min(1).default(200),
  MAX_EMAILS_PER_HOUR_GLOBAL: z.coerce.number().int().min(0).default(0),

  ELASTICSEARCH_ENABLED: boolFromEnv(true),
  ELASTICSEARCH_NODE: z.string().url().default("http://localhost:9200"),
  ELASTICSEARCH_USERNAME: optionalString,
  ELASTICSEARCH_PASSWORD: optionalString,
  ELASTICSEARCH_INDEX: z.string().regex(/^[a-z0-9][a-z0-9_-]*$/).default("reachinbox-emails"),

  SLACK_CLIENT_ID: optionalString,
  SLACK_CLIENT_SECRET: optionalString,
  SLACK_REDIRECT_URI: optionalString,
  SLACK_SCOPES: z.string().default("chat:write,incoming-webhook,channels:read,team:read"),
  SLACK_DEFAULT_CHANNEL: optionalString,

  BULL_BOARD_USER: optionalString,
  BULL_BOARD_PASSWORD: optionalString,

  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace"])
    .default("info"),
  DEMO_USER_EMAIL: z.string().email().default("demo@reachinbox.ai"),
  DEMO_USER_PASSWORD: z.string().min(8).max(128).default("demo1234"),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error("❌ Invalid environment configuration:");
  // eslint-disable-next-line no-console
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const env = parsed.data;

export const config = {
  env: env.NODE_ENV,
  isProduction: env.NODE_ENV === "production",
  port: env.PORT,
  backendUrl: env.BACKEND_URL.replace(/\/$/, ""),
  frontendUrl: env.FRONTEND_URL.replace(/\/$/, ""),
  databaseUrl: env.DATABASE_URL,
  redisUrl: env.REDIS_URL,

  jwt: {
    secret: env.JWT_SECRET,
    expiresInDays: env.JWT_EXPIRES_IN_DAYS,
  },

  google: {
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri:
      env.GOOGLE_REDIRECT_URI ?? `${env.BACKEND_URL.replace(/\/$/, "")}/api/auth/google/callback`,
    enabled: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
  },

  slack: {
    clientId: env.SLACK_CLIENT_ID,
    clientSecret: env.SLACK_CLIENT_SECRET,
    redirectUri:
      env.SLACK_REDIRECT_URI ?? `${env.BACKEND_URL.replace(/\/$/, "")}/api/slack/callback`,
    scopes: env.SLACK_SCOPES,
    defaultChannel: env.SLACK_DEFAULT_CHANNEL,
    enabled: Boolean(env.SLACK_CLIENT_ID && env.SLACK_CLIENT_SECRET),
  },

  devLoginEnabled: env.ENABLE_DEV_LOGIN,

  worker: {
    queueName: env.QUEUE_NAME,
    concurrency: env.WORKER_CONCURRENCY,
    maxAttempts: env.MAX_JOB_ATTEMPTS,
    minDelayMs: env.MIN_DELAY_BETWEEN_EMAILS_MS,
    hourlyLimitPerSender: env.MAX_EMAILS_PER_HOUR_PER_SENDER,
    hourlyLimitGlobal: env.MAX_EMAILS_PER_HOUR_GLOBAL,
  },

  elastic: {
    enabled: env.ELASTICSEARCH_ENABLED,
    node: env.ELASTICSEARCH_NODE,
    username: env.ELASTICSEARCH_USERNAME,
    password: env.ELASTICSEARCH_PASSWORD,
    index: env.ELASTICSEARCH_INDEX,
  },

  bullBoard: {
    user: env.BULL_BOARD_USER,
    password: env.BULL_BOARD_PASSWORD,
    get enabled() {
      return Boolean(env.BULL_BOARD_USER && env.BULL_BOARD_PASSWORD);
    },
  },

  logLevel: env.LOG_LEVEL,
  demoUserEmail: env.DEMO_USER_EMAIL,
  demoUserPassword: env.DEMO_USER_PASSWORD,
} as const;

export type AppConfig = typeof config;
