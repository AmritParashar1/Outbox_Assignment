import { ApiError } from "./api-error";
import type {
  EmailListResponse,
  EmailRow,
  MeResponse,
  Sender,
  StatsResponse,
} from "./types";

const STORAGE_KEY = "outbox-demo-state-v1";
const VERSION = 1;
const DEMO_EMAIL = "demo@reachinbox.ai";
const DEMO_PASSWORD = "demo1234";
const DEMO_USER = {
  id: "demo-user",
  email: DEMO_EMAIL,
  name: "Demo User",
  avatarUrl: null,
};

interface DemoState {
  version: number;
  savedAt: number;
  authed: boolean;
  slackConnected: boolean;
  senders: Sender[];
  scheduled: EmailRow[];
  sent: EmailRow[];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function notificationsBody(subject: string): string {
  return `Hi there,\n\n${subject}\n\nBest,\nAva`;
}

function makeSender(id: string, name: string, email: string): Sender {
  return { id, name, email, hourlyLimit: 200, createdAt: new Date().toISOString() };
}

function scheduledEmail(
  index: number,
  subject: string,
  body: string,
  status: EmailRow["status"],
  minutesFromNow: number,
  sender: Sender,
  extra: Partial<EmailRow> = {},
): EmailRow {
  const now = Date.now();
  return {
    id: `demo-scheduled-${index}`,
    seq: index,
    to: ["john.smith@acme.com", "priya.nair@northwind.io", "sam.lee@globex.com", "maya.patel@initech.dev"][
      index % 4
    ]!,
    subject,
    body,
    status,
    scheduledAt: new Date(now + minutesFromNow * 60_000).toISOString(),
    sentAt: null,
    nextAttemptAt: null,
    attempts: 0,
    lastError: null,
    previewUrl: null,
    messageId: null,
    createdAt: new Date(now - (index + 1) * 60_000).toISOString(),
    sender: { id: sender.id, name: sender.name, email: sender.email },
    ...extra,
  };
}

function sentEmail(
  index: number,
  to: string,
  subject: string,
  body: string,
  hoursAgo: number,
  sender: Sender,
): EmailRow {
  const now = Date.now();
  return {
    id: `demo-sent-${index}`,
    seq: 100 + index,
    to,
    subject,
    body,
    status: "SENT",
    scheduledAt: new Date(now - hoursAgo * 3_600_000).toISOString(),
    sentAt: new Date(now - hoursAgo * 3_600_000 + 4000).toISOString(),
    nextAttemptAt: null,
    attempts: 1,
    lastError: null,
    previewUrl: `https://ethereal.email/message/demo-preview-${index}`,
    messageId: `<demo-${index}@ethereal.email>`,
    createdAt: new Date(now - (hoursAgo + 1) * 3_600_000).toISOString(),
    sender: { id: sender.id, name: sender.name, email: sender.email },
  };
}

function seedState(): DemoState {
  const ava = makeSender("demo-sender-ava", "Ava from Outbox", "ava.reyes@ethereal.email");
  const noah = makeSender("demo-sender-noah", "Noah from Outbox", "noah.kim@ethereal.email");

  return {
    version: VERSION,
    savedAt: Date.now(),
    authed: false,
    slackConnected: true,
    senders: [ava, noah],
    scheduled: [
      scheduledEmail(
        0,
        "Meeting follow up - Scheduled",
        notificationsBody("Just following up on our meeting — does a quick call this week make sense?"),
        "SCHEDULED",
        45,
        ava,
      ),
      scheduledEmail(
        1,
        "Re: Quick idea for your outreach",
        notificationsBody("Loved your latest launch. We help teams reply to high-intent leads faster."),
        "SCHEDULED",
        120,
        noah,
      ),
      scheduledEmail(
        2,
        "Load test follow-up",
        notificationsBody(
          "This message is part of a 1,000-email load test. The hourly quota was exhausted, so the job was rescheduled instead of dropped.",
        ),
        "RESCHEDULED",
        300,
        ava,
        {
          nextAttemptAt: new Date(Date.now() + 22 * 60_000).toISOString(),
          attempts: 1,
        },
      ),
      scheduledEmail(
        3,
        "A 2-minute demo of Outbox",
        notificationsBody("A two-minute demo is all it takes to see how ReachInbox engages high-intent leads."),
        "SCHEDULED",
        26 * 60,
        noah,
      ),
    ],
    sent: [
      sentEmail(
        1,
        "alex@example.com",
        "Following up on our chat",
        notificationsBody("Thanks for the chat yesterday. Sharing the scheduler notes we discussed."),
        3,
        ava,
      ),
      sentEmail(
        2,
        "john.smith@acme.com",
        "Meeting follow up",
        notificationsBody("Just following up on our meeting — does a quick call this week make sense?"),
        9,
        noah,
      ),
      sentEmail(
        3,
        "priya.nair@northwind.io",
        "Quick idea for your outreach",
        notificationsBody("Loved your latest launch. We help teams reply to high-intent leads faster."),
        26,
        ava,
      ),
      sentEmail(
        4,
        "maya.patel@initech.dev",
        "A 2-minute demo of Outbox",
        notificationsBody("A two-minute demo is all it takes to see how ReachInbox engages high-intent leads."),
        50,
        noah,
      ),
    ],
  };
}

function readState(): DemoState {
  if (typeof window === "undefined") return seedState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seeded = seedState();
      writeState(seeded);
      return seeded;
    }
    const parsed = JSON.parse(raw) as DemoState;
    if (parsed.version !== VERSION || Date.now() - parsed.savedAt > 7 * 24 * 3_600_000) {
      const seeded = seedState();
      writeState(seeded);
      return seeded;
    }
    return parsed;
  } catch {
    return seedState();
  }
}

function writeState(state: DemoState): void {
  if (typeof window === "undefined") return;
  state.savedAt = Date.now();
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

async function readBody<T>(init?: RequestInit): Promise<T> {
  if (!init?.body) return {} as T;
  if (typeof init.body === "string") return JSON.parse(init.body) as T;
  return {} as T;
}

function statusCount(state: DemoState, status: EmailRow["status"]): number {
  return state.scheduled.filter((email) => email.status === status).length;
}

function stats(state: DemoState): StatsResponse {
  const counts = {
    SCHEDULED: statusCount(state, "SCHEDULED"),
    RESCHEDULED: statusCount(state, "RESCHEDULED"),
    PROCESSING: statusCount(state, "PROCESSING"),
    SENT: state.sent.length,
    FAILED: 2,
    CANCELLED: 0,
  };
  return {
    counts,
    summary: {
      scheduled: counts.SCHEDULED + counts.RESCHEDULED + counts.PROCESSING,
      sent: counts.SENT,
      failed: counts.FAILED,
      cancelled: 0,
    },
    sentLast24h: state.sent.filter(
      (email) => email.sentAt && Date.now() - new Date(email.sentAt).getTime() < 24 * 3_600_000,
    ).length,
    senders: state.senders.map((sender, index) => ({
      id: sender.id,
      name: sender.name,
      email: sender.email,
      limit: sender.hourlyLimit ?? 200,
      used: [34, 12][index] ?? 6,
      remaining: 200 - ([34, 12][index] ?? 6),
      resetAt: new Date(Date.now() + 31 * 60_000).toISOString(),
    })),
    global: { limit: 0, used: 0, remaining: null },
    queue: {
      waiting: 0,
      delayed: state.scheduled.length,
      active: 0,
      completed: state.sent.length,
      failed: 2,
    },
    windowStart: new Date(Date.now() - 29 * 60_000).toISOString(),
    windowEnd: new Date(Date.now() + 31 * 60_000).toISOString(),
    config: { concurrency: 5, minDelayMs: 2000, hourlyLimitPerSender: 200 },
  };
}

export async function demoFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  await sleep(160 + Math.floor(Math.random() * 140));

  const url = new URL(path, "http://demo.local");
  const state = readState();
  const method = (init.method ?? "GET").toUpperCase();

  // --- Auth ---------------------------------------------------------------
  if (url.pathname === "/api/auth/config") {
    return {
      googleEnabled: true,
      devLoginEnabled: true,
      slackEnabled: true,
      demoMode: true,
      demoEmail: DEMO_EMAIL,
      demoPassword: DEMO_PASSWORD,
    } as T;
  }

  if (url.pathname === "/api/auth/me") {
    if (!state.authed) throw new ApiError(401, "Not authenticated.");
    return {
      user: DEMO_USER,
      slack: {
        connected: state.slackConnected,
        teamName: state.slackConnected ? "Outbox Labs" : null,
        channelName: state.slackConnected ? "scheduler-alerts" : null,
        method: state.slackConnected ? "webhook" : null,
      },
      googleEnabled: true,
      devLoginEnabled: true,
      slackOAuthEnabled: true,
    } as MeResponse as T;
  }

  if (
    ["/api/auth/login", "/api/auth/register", "/api/auth/dev", "/api/auth/google"].includes(
      url.pathname,
    )
  ) {
    state.authed = true;
    writeState(state);
    return { user: DEMO_USER } as T;
  }

  if (url.pathname === "/api/auth/logout") {
    state.authed = false;
    writeState(state);
    return { ok: true } as T;
  }

  // --- Senders ------------------------------------------------------------
  if (url.pathname === "/api/senders" && method === "GET") {
    return { senders: state.senders } as T;
  }

  if (url.pathname === "/api/senders" && method === "POST") {
    const body = await readBody<{ name?: string }>(init);
    const sender: Sender = {
      id: `demo-sender-${Date.now()}`,
      name: body.name?.trim() || `Sender ${state.senders.length + 1}`,
      email: `sender.${state.senders.length + 1}@ethereal.email`,
      hourlyLimit: 200,
      createdAt: new Date().toISOString(),
    };
    state.senders.push(sender);
    writeState(state);
    return { sender } as T;
  }

  // --- Emails -------------------------------------------------------------
  if (url.pathname === "/api/emails/stats") {
    return stats(state) as T;
  }

  if (url.pathname === "/api/emails" && method === "GET") {
    const view = url.searchParams.get("view") ?? "scheduled";
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const page = Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
    const limit = Math.max(1, Number.parseInt(url.searchParams.get("limit") ?? "10", 10) || 10);

    const allowed: Record<string, EmailRow["status"][] | null> = {
      scheduled: ["SCHEDULED", "RESCHEDULED", "PROCESSING"],
      sent: ["SENT"],
      failed: ["FAILED"],
      cancelled: ["CANCELLED"],
      all: null,
    };
    const base =
      view === "sent" ? state.sent : view === "scheduled" ? state.scheduled : [...state.scheduled, ...state.sent];
    let items = base.filter((email) => {
      const statuses = allowed[view] ?? null;
      return !statuses || statuses.includes(email.status);
    });

    if (q) {
      items = items.filter((email) =>
        [email.to, email.subject, email.body, email.sender?.email, email.sender?.name]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(q)),
      );
    }

    items = [...items].sort((a, b) =>
      view === "sent"
        ? new Date(b.sentAt ?? b.createdAt ?? 0).getTime() -
          new Date(a.sentAt ?? a.createdAt ?? 0).getTime()
        : new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime(),
    );

    const total = items.length;
    const start = (page - 1) * limit;
    return {
      items: items.slice(start, start + limit),
      total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
      source: q ? "elasticsearch" : "postgres",
      view,
    } as EmailListResponse as T;
  }

  if (url.pathname === "/api/emails" && method === "POST") {
    const body = await readBody<{
      senderId: string;
      to: string;
      subject: string;
      body: string;
      scheduledAt: string;
      idempotencyKey?: string;
    }>(init);
    const sender = state.senders.find((item) => item.id === body.senderId) ?? state.senders[0];
    if (!sender) throw new ApiError(400, "Create a sender first.");

    const email: EmailRow = {
      id: `demo-new-${Date.now()}`,
      seq: 500 + state.scheduled.length,
      to: body.to,
      subject: body.subject,
      body: body.body,
      status: "SCHEDULED",
      scheduledAt: body.scheduledAt || new Date(Date.now() + 3_600_000).toISOString(),
      sentAt: null,
      nextAttemptAt: null,
      attempts: 0,
      lastError: null,
      previewUrl: null,
      messageId: null,
      createdAt: new Date().toISOString(),
      sender: { id: sender.id, name: sender.name, email: sender.email },
    };
    state.scheduled.push(email);
    writeState(state);
    return { email, job: { id: email.id, delayMs: 1000 } } as T;
  }

  if (url.pathname.startsWith("/api/emails/") && method === "DELETE") {
    const id = url.pathname.split("/").pop();
    const email = state.scheduled.find((item) => item.id === id);
    state.scheduled = state.scheduled.filter((item) => item.id !== id);
    writeState(state);
    return {
      email: email ? { ...email, status: "CANCELLED" } : { id, status: "CANCELLED" },
      message: "Email cancelled.",
    } as T;
  }

  // --- Slack --------------------------------------------------------------
  if (url.pathname === "/api/slack/status") {
    return {
      connected: state.slackConnected,
      teamName: state.slackConnected ? "Outbox Labs" : null,
      channelName: state.slackConnected ? "scheduler-alerts" : null,
      method: state.slackConnected ? "webhook" : null,
      oauthEnabled: true,
      scopes: "chat:write,incoming-webhook,channels:read,team:read",
    } as T;
  }

  if (url.pathname === "/api/slack/test") {
    if (!state.slackConnected) throw new ApiError(400, "Connect Slack first.");
    return { ok: true } as T;
  }

  if (url.pathname === "/api/slack/disconnect") {
    state.slackConnected = false;
    writeState(state);
    return { ok: true, slack: { connected: false } } as T;
  }

  if (url.pathname === "/api/slack/webhook") {
    state.slackConnected = true;
    writeState(state);
    return { ok: true, slack: { connected: true } } as T;
  }

  throw new ApiError(404, `Demo API has no mock for ${method} ${url.pathname}`);
}
