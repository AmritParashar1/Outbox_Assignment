export type EmailStatus =
  | "SCHEDULED"
  | "RESCHEDULED"
  | "PROCESSING"
  | "SENT"
  | "FAILED"
  | "CANCELLED";

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
}

export interface SlackState {
  connected: boolean;
  teamName?: string | null;
  channelName?: string | null;
  method?: string | null;
  oauthEnabled?: boolean;
  scopes?: string;
}

export interface MeResponse {
  user: User;
  slack: SlackState;
  googleEnabled: boolean;
  devLoginEnabled: boolean;
  slackOAuthEnabled: boolean;
}

export interface Sender {
  id: string;
  name: string;
  email: string;
  hourlyLimit?: number | null;
  createdAt?: string;
}

export interface EmailSender {
  id: string;
  name: string;
  email: string;
}

export interface EmailRow {
  id: string;
  seq?: number;
  to: string;
  subject: string;
  body?: string;
  status: EmailStatus;
  scheduledAt: string;
  sentAt?: string | null;
  nextAttemptAt?: string | null;
  attempts?: number;
  lastError?: string | null;
  previewUrl?: string | null;
  messageId?: string | null;
  createdAt?: string;
  sender?: EmailSender | null;
}

export interface EmailListResponse {
  items: EmailRow[];
  total: number;
  page: number;
  limit: number;
  pages: number;
  source: "postgres" | "elasticsearch";
  view: string;
}

export interface SenderUsage {
  id: string;
  name: string;
  email: string;
  limit: number;
  used: number;
  remaining: number;
  resetAt: string;
}

export interface StatsResponse {
  counts: Record<EmailStatus, number>;
  summary: {
    scheduled: number;
    sent: number;
    failed: number;
    cancelled: number;
  };
  sentLast24h: number;
  senders: SenderUsage[];
  global: {
    limit: number;
    used: number;
    remaining: number | null;
  };
  queue: {
    waiting?: number;
    delayed?: number;
    active?: number;
    completed?: number;
    failed?: number;
  };
  windowStart: string;
  windowEnd: string;
  config: {
    concurrency: number;
    minDelayMs: number;
    hourlyLimitPerSender: number;
  };
}

export interface AuthConfig {
  googleEnabled: boolean;
  devLoginEnabled: boolean;
  slackEnabled: boolean;
  demoMode?: boolean;
  demoEmail?: string;
  demoPassword?: string;
}
