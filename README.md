# ReachInbox · Full-stack Email Job Scheduler

A production-grade slice of [ReachInbox](https://reachinbox.ai): schedule cold emails, send them through per-sender Ethereal SMTP accounts, enforce Redis-backed hourly quotas, survive restarts without losing or duplicating jobs, search everything with Elasticsearch, and get a **real Slack message** when a sender runs out of quota.

Built for the ReachInbox Software Development Intern assignment.

---

## What's inside

| Requirement | How it's implemented |
| --- | --- |
| Schedule emails via API | `POST /api/emails` → PostgreSQL + BullMQ delayed job |
| No cron / no polling | BullMQ delayed jobs persisted in Redis (`delay` = scheduled time − now) |
| Relational storage | PostgreSQL via Prisma (`User`, `Sender`, `Email`, `SlackIntegration`) |
| Multiple senders | Each sender is a real Ethereal Email account with its own SMTP credentials; senders are per user |
| Send via Ethereal SMTP | Nodemailer transport per sender, pooled, with preview URLs |
| Elasticsearch search | Emails indexed on every state change; full-text search over recipient / subject / body / sender with PostgreSQL fallback |
| Live BullMQ dashboard | Bull Board mounted at `http://localhost:4000/admin/queues` |
| Restart-safe | Redis AOF + delayed jobs + DB state + deterministic job ids |
| Idempotency | `jobId = email.id`, guarded status transitions, optional unique `idempotencyKey` |
| Worker concurrency | `WORKER_CONCURRENCY` (default `5`) |
| Minimum delay between sends | BullMQ worker limiter, `1 send / 2000 ms` across **all** workers (`MIN_DELAY_BETWEEN_EMAILS_MS`) |
| Hourly rate limiting | Atomic Redis Lua counters, per sender **and** optional global, shared across instances |
| Over-limit behaviour | Job is delayed to the next hour window with a reserved slot — never dropped, order preserved |
| Slack alert on limit | Real OAuth v2 flow, per-user token/webhook, live `chat.postMessage` once per sender + window |
| Slack disconnect/reconnect | Missing integration = no notification, no crash; reconnect works with no redeploy |
| Google login | Real Google OAuth 2.0 authorization-code flow, httpOnly JWT cookie, plus real email/password accounts |
| Dashboard | Next.js 16 + React 19 + Tailwind: a Gmail-style light UI with green Outbox accents, following the provided Figma |

### Stack

- **Backend** — Node.js, TypeScript, Express 4, Prisma, BullMQ, Redis, PostgreSQL 16, Elasticsearch 8, Nodemailer (Ethereal), Bull Board, Zod, Pino
- **Frontend** — Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS, lucide-react, sonner
- **Infra** — Docker Compose for PostgreSQL, Redis (AOF enabled) and Elasticsearch

### Design

The dashboard follows the provided [Figma](https://www.figma.com/design/kOTwGlESjijCYnMgtHfvfU/Outbox-Labs-Assignment?node-id=59-4050) direction: a light Gmail-style workspace with the Outbox cube logo, green accents, orange schedule chips, a left rail with Scheduled/Sent counts, and a full-page **Compose New Email** screen with a rich-text toolbar and a **Send Later** popover.

### Screenshots

| Login | Scheduled |
| --- | --- |
| ![Login screen](docs/login.png) | ![Scheduled emails](docs/scheduled.png) |

| Compose | Send Later |
| --- | --- |
| ![Compose new email](docs/compose.png) | ![Send later popover](docs/compose-schedule.png) |

![Slack alerts](docs/slack.png)

### Demo video

[Watch the 2-minute narrated walkthrough](docs/Outbox-Email-Scheduler-Demo.mp4) — login, compose with **Send Later**, scheduled queue, Elasticsearch search, rate-limited retry details, sent emails and Slack alerts. The recording uses a mocked API backend so it can be produced without Docker; for a real end-to-end recording, run the stack and capture the same flow.

### Host a frontend-only demo (no backend)

The fastest way to publish a clickable demo:

- **Vercel** — import the repo, set **Root Directory** to `frontend`, and add:
  ```
  NEXT_PUBLIC_DEMO_MODE=true
  NEXT_PUBLIC_API_URL=
  ```
- **Railway/Render/Fly** — deploy the repo with Dockerfile **`Dockerfile.demo`**, expose port `3000`.

In demo mode the UI runs entirely in the browser with seeded mock data in `localStorage`: login, compose, Send Later, scheduled/sent lists, search, cancellation, Slack test and the demo badge all work. It is clearly labelled **Demo mode · mock data**, does not send real emails, and needs no database or Redis. See [DEPLOYMENT.md](DEPLOYMENT.md#option-0--frontend-only-demo-with-mock-data-easiest-hosted-link).

---

## Architecture

```
                    ┌──────────────────────────────┐
                    │  Next.js dashboard (:3000)   │
                    │  compose · scheduled · sent  │
                    │  search · slack settings     │
                    └──────────────┬───────────────┘
                          REST + httpOnly JWT cookie
                                   │
                    ┌──────────────▼───────────────┐
                    │  Express API (:4000)         │
                    │  auth · emails · senders     │
                    │  slack OAuth · /health       │
                    └───┬───────────┬──────────┬───┘
                        │           │          │
              Prisma ───▼───┐   ┌───▼─────┐  ┌─▼──────────────┐
        PostgreSQL         │   │ Redis   │  │ Elasticsearch  │
        users, senders,    │   │ delayed │  │ email index    │
        emails, slack      │   │ jobs +  │  │ (search)       │
                           │   │ quotas  │  └────────────────┘
                           │   └───┬─────┘
                           │       │ BullMQ
                    ┌──────▼───────▼────────────┐
                    │  Email worker(s)          │
                    │  concurrency = N          │
                    │  limiter = 1 / 2s         │
                    └───┬─────────┬─────────┬───┘
                        │         │         │
              Ethereal SMTP   Slack API   ES index update
              (per sender)   (OAuth token)
```

### Project structure

```
.
├── docker-compose.yml          # PostgreSQL + Redis + Elasticsearch
├── .env.example                # backend / shared configuration
├── backend/
│   ├── prisma/schema.prisma
│   └── src/
│       ├── config.ts           # Zod-validated env
│       ├── app.ts              # Express app + Bull Board
│       ├── index.ts            # API + worker bootstrap, graceful shutdown
│       ├── middleware/auth.ts  # JWT session (cookie or bearer)
│       ├── queue/
│       │   ├── queue.ts        # producer, delayed job options, idempotent jobId
│       │   ├── worker.ts       # SMTP send + quota + reschedule + ES sync
│       │   └── dashboard.ts    # Bull Board at /admin/queues
│       ├── routes/             # auth, senders, emails, slack
│       ├── services/
│       │   ├── rate-limiter.ts # atomic Lua quota + next-window slot reservation
│       │   ├── mailer.ts       # Ethereal SMTP transports
│       │   ├── elasticsearch.ts
│       │   ├── slack.ts        # OAuth exchange + notifications
│       │   └── senders.ts      # Ethereal account provisioning
│       └── scripts/seed.ts     # demo data + 1000-email load test
└── frontend/
    ├── app/login/              # Google login + dev fallback
    ├── app/dashboard/          # compose, scheduled, sent, slack
    ├── components/
    └── lib/
```

---

## Quick start

### 1. Prerequisites

- Node.js **20.9+** (tested on Node 24)
- Docker Desktop (or local PostgreSQL 16, Redis 7 and Elasticsearch 8)

### 2. Start infrastructure

```bash
docker compose up -d
docker compose ps          # wait until postgres/redis/elasticsearch are healthy
```

### 3. Configure environment

```bash
cp .env.example .env
cp frontend/.env.local.example frontend/.env.local
```

Generate a real JWT secret and put it in `.env`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Everything else works out of the box for a local demo. Google/Slack credentials are optional — see [OAuth setup](#oauth-setup).

> The local `.env` in this workspace already contains a generated JWT secret so the project runs immediately after cloning in this workspace.

### 4. Install, migrate, seed

```bash
npm install
npm run db:push      # creates tables from prisma/schema.prisma
npm run seed         # demo user + 2 Ethereal senders + 3 scheduled emails
```

`npm run seed` creates **real Ethereal Email accounts** (requires internet access). It prints the demo user and sender addresses.

### 5. Run

```bash
npm run dev
```

| Service | URL |
| --- | --- |
| Dashboard | http://localhost:3000 |
| API | http://localhost:4000 |
| BullMQ dashboard | http://localhost:4000/admin/queues |
| Health check | http://localhost:4000/health |

Sign in with Google, with the demo email/password, or with a newly registered email account:

```
demo@reachinbox.ai
demo1234
```

The demo account is created by `npm run seed` with `DEMO_USER_PASSWORD`. A **dev email login** (no password) is also available on the login screen while `ENABLE_DEV_LOGIN=true`; disable it for production.

---

## OAuth setup

### Google login (required by the assignment)

1. Google Cloud Console → **APIs & Services → Credentials → Create credentials → OAuth client ID → Web application**.
2. Authorized redirect URI (exact):
   `http://localhost:4000/api/auth/google/callback`
3. Add to `.env` and restart the API:
   ```env
   GOOGLE_CLIENT_ID=...
   GOOGLE_CLIENT_SECRET=...
   GOOGLE_REDIRECT_URI=http://localhost:4000/api/auth/google/callback
   ```
4. The login page now sends users to Google. On callback the backend upserts the user and sets an httpOnly JWT cookie. The `state` parameter is validated against an httpOnly cookie (CSRF protection).

### Slack alerts (required by the assignment)

1. Create an app at https://api.slack.com/apps.
2. **OAuth & Permissions** → Redirect URL:
   `http://localhost:4000/api/slack/callback`
3. Bot token scopes: `chat:write`, `channels:read`, `team:read`. The authorize request also asks for `incoming-webhook` so the app can post to a channel immediately.
4. Add to `.env` and restart:
   ```env
   SLACK_CLIENT_ID=...
   SLACK_CLIENT_SECRET=...
   SLACK_REDIRECT_URI=http://localhost:4000/api/slack/callback
   ```
5. In the dashboard open **Slack alerts → Connect Slack**, approve the workspace/channel. The backend exchanges the code (`oauth.v2.access`), stores the bot token + incoming webhook per user, and redirects back.
6. Press **Send test message** to verify the integration.

If Slack is not configured, the UI offers an **incoming webhook** fallback (send a test message before saving). Without any integration, rate-limit hit notifications are simply skipped — no crash.

---

## How the scheduler works

### 1. Scheduling is one write + one delayed job

`POST /api/emails` validates the payload, verifies sender ownership, stores the email in PostgreSQL and adds a BullMQ job:

```ts
await queue.add("send-email", { emailId }, {
  jobId: email.id,          // idempotent: same email can never create two jobs
  delay: scheduledAt - now, // delayed job, no cron, no polling
  attempts: 5,
  backoff: { type: "exponential", delay: 5_000 },
  removeOnComplete: { age: 7 * 24 * 3600, count: 10_000 },
});
```

### 2. Worker pipeline

```
load email → skip if SENT/CANCELLED (idempotency)
           → atomically consume an hourly slot in Redis
               ├─ denied → update status RESCHEDULED
               │           → notify Slack (once per sender/window)
               │           → job.moveToDelayed(next window + slot) + DelayedError
               └─ allowed → status PROCESSING → Ethereal SMTP send
                           → status SENT + preview URL + Elasticsearch update
                           → on failure: retry with exponential backoff, then FAILED
```

### 3. Concurrency & minimum send gap

- `WORKER_CONCURRENCY=5` lets up to five jobs be prepared in parallel (DB reads, Slack, ES).
- BullMQ's worker limiter is `{ max: 1, duration: MIN_DELAY_BETWEEN_EMAILS_MS }` (default **2 seconds**). The limiter state lives in Redis, so the gap holds across **all workers and instances**.
- The non-negotiable "min delay between sends" is therefore **2 s between SMTP sends**, configurable via `MIN_DELAY_BETWEEN_EMAILS_MS`.

### 4. Hourly rate limiting (Redis, multi-worker safe)

One atomic Lua script checks both the per-sender and optional global counters and only increments when both have room:

```lua
local count = tonumber(redis.call('GET', senderKey) or '0')
if count >= senderLimit then return {0, count, 0} end
-- same check for the optional global key
count = redis.call('INCR', senderKey)
if count == 1 then redis.call('PEXPIRE', senderKey, ttl) end
return {1, count, globalCount}
```

- Keys are scoped by **UTC hour window + sender** (`rl:sender:<id>:<windowStart>`), TTL ≈ 2 hours.
- Limits are configurable and never hardcoded: `MAX_EMAILS_PER_HOUR_PER_SENDER` (default **200**) and optional `MAX_EMAILS_PER_HOUR_GLOBAL` (`0` = disabled). A sender can override its quota through `hourlyLimit` on the `Sender` row.
- The custom Lua counter is used instead of BullMQ's global limiter for the hourly quota because BullMQ's limiter cannot key by sender. Trade-off: one extra Redis round-trip per send (`EVAL`), but the check + increment is atomic and works with any number of workers.

### 5. Over the limit: delay, never drop

When a slot is unavailable, the worker:

1. marks the email `RESCHEDULED` (with `nextAttemptAt` for the UI),
2. reserves a **slot in the next hour window** via `INCR rl:slot:<sender>:<window>` and computes
   `retryAt = nextWindowStart + slotIndex * minDelayMs`,
3. notifies Slack (guarded by `SET NX` per sender + window),
4. calls `job.moveToDelayed(retryAt, token)` and throws `DelayedError`.

Nothing is failed or lost, and jobs retry in roughly their original order. If a window still overflows, the same logic rolls jobs into the following window.

### 6. Restart safety & idempotency

| Failure | Behaviour |
| --- | --- |
| API/worker restarts | Delayed jobs live in Redis (AOF enabled in `docker-compose.yml`); the worker resumes at the correct time |
| Job re-delivered after a crash | The worker skips emails already `SENT`/`CANCELLED`; `jobId = email.id` prevents duplicate jobs |
| Duplicate HTTP request | Optional `idempotencyKey` is unique in PostgreSQL; repeat requests return the original email with `deduplicated: true` |
| Concurrent workers | BullMQ's job lock guarantees one active worker per job; hourly counters are atomic |
| BullMQ stalled job | Re-processed once (status allowed to move from `PROCESSING`), DB remains the source of truth |

At-most-once delivery can only be broken by a crash between the SMTP handshake and the DB write; that window is unavoidable with SMTP. The design documents this trade-off rather than hiding it.

### 7. Behaviour under load — 1000 emails at the same time

Schedule 1000 jobs for the same minute:

```bash
npm run loadtest          # 1000 emails across the two seeded senders
```

What happens:

- 1000 delayed jobs appear in BullMQ (`/admin/queues` → *Delayed*).
- The worker starts jobs at **1 per 2 s** (≈1800/hour global ceiling from the limiter).
- Per-sender quota (200/hour) fills after ~200 sends per sender. The rest are marked `RESCHEDULED` and parked at `nextWindowStart + slot × 2 s` — no drops, approximate FIFO.
- Slack receives **one** alert per sender per window (the Redis `SET NX` guard avoids alert storms).
- The dashboard shows live quota usage, delayed counts and retry times.
- In practice Ethereal is never asked to deliver thousands of emails in a burst.

For a quick manual demo, set `MAX_EMAILS_PER_HOUR_PER_SENDER=2` in `.env`, restart, connect Slack, and schedule three emails — the third one triggers a real Slack message and moves to the next window.

### 8. Search

Every create / status change is indexed into `reachinbox-emails` (Elasticsearch). The list endpoints accept `q` and run a fuzzy `multi_match` over recipient, subject, body and sender. If Elasticsearch is disabled or unreachable, search transparently falls back to PostgreSQL `ILIKE`; the API response reports `source: "elasticsearch" | "postgres"` and the UI shows a small badge.

---

## API reference

All routes are JSON. Authentication is the httpOnly `reachinbox_token` cookie (or `Authorization: Bearer <jwt>`).

| Method | Route | Description |
| --- | --- | --- |
| GET | `/health` | DB + Redis health |
| GET | `/api/auth/config` | Which login methods are enabled |
| GET | `/api/auth/google` | Start Google OAuth |
| GET | `/api/auth/google/callback` | OAuth callback → session cookie |
| POST | `/api/auth/dev` | Dev email login (if enabled) |
| GET | `/api/auth/me` | Current user + Slack status |
| POST | `/api/auth/login` | Email + password login |
| POST | `/api/auth/register` | Email + password sign-up |
| POST | `/api/auth/logout` | Clear session |
| GET | `/api/senders` | List senders |
| POST | `/api/senders` | Create an Ethereal sender (`{ name?, hourlyLimit? }`) |
| DELETE | `/api/senders/:id` | Delete a sender with no email history |
| POST | `/api/emails` | Schedule an email `{ senderId, to, subject, body, scheduledAt, idempotencyKey? }` |
| GET | `/api/emails?view=scheduled\|sent\|failed\|cancelled\|all&q=&page=&limit=` | Paginated, searchable list |
| GET | `/api/emails/stats` | Counts, queue depth, per-sender quota usage |
| GET | `/api/emails/:id` | Email detail |
| DELETE | `/api/emails/:id` | Cancel a pending email (removes the delayed job) |
| GET | `/api/slack/status` | Connection status |
| GET | `/api/slack/install` | Start Slack OAuth |
| GET | `/api/slack/callback` | Slack OAuth callback |
| POST | `/api/slack/disconnect` | Remove stored integration |
| POST | `/api/slack/test` | Send a test message |
| POST | `/api/slack/webhook` | Connect an incoming webhook (fallback) |
| GET | `/admin/queues` | Bull Board UI |

Example:

```bash
curl -X POST http://localhost:4000/api/emails \
  -H "Content-Type: application/json" \
  -H "Cookie: reachinbox_token=<jwt>" \
  -d '{
    "senderId": "<sender-uuid>",
    "to": "prospect@example.com",
    "subject": "Quick idea",
    "body": "Hi!\n\nWorth a chat?\n\n— Ava",
    "scheduledAt": "2026-12-13T18:30:00.000Z",
    "idempotencyKey": "campaign-42-prospect-7"
  }'
```

---

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | API port |
| `BACKEND_URL` / `FRONTEND_URL` | `http://localhost:4000` / `:3000` | URL bases + CORS |
| `DATABASE_URL` | local Postgres | Prisma connection |
| `REDIS_URL` | `redis://localhost:6379` | BullMQ + counters |
| `JWT_SECRET` | dev fallback | Session signing (set in production) |
| `JWT_EXPIRES_IN_DAYS` | `7` | Session lifetime |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | — | Google OAuth |
| `ENABLE_DEV_LOGIN` | `true` | Email-only login fallback |
| `QUEUE_NAME` | `email-jobs` | BullMQ queue name |
| `WORKER_CONCURRENCY` | `5` | Worker concurrency |
| `MAX_JOB_ATTEMPTS` | `5` | SMTP retry attempts |
| `MIN_DELAY_BETWEEN_EMAILS_MS` | `2000` | Minimum gap between sends |
| `MAX_EMAILS_PER_HOUR_PER_SENDER` | `200` | Per-sender hourly quota |
| `MAX_EMAILS_PER_HOUR_GLOBAL` | `0` | Optional global hourly cap |
| `ELASTICSEARCH_ENABLED` | `true` | Disable to use DB search only |
| `ELASTICSEARCH_NODE` / `ELASTICSEARCH_INDEX` | local / `reachinbox-emails` | ES connection + index |
| `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET` / `SLACK_REDIRECT_URI` | — | Slack OAuth |
| `SLACK_SCOPES` | `chat:write,incoming-webhook,channels:read,team:read` | Requested scopes |
| `SLACK_DEFAULT_CHANNEL` | — | Channel for bot-token posting when no webhook |
| `BULL_BOARD_USER` / `BULL_BOARD_PASSWORD` | empty | Optional Basic Auth for `/admin/queues` |
| `DEMO_USER_EMAIL` | `demo@reachinbox.ai` | Seed user |
| `DEMO_USER_PASSWORD` | `demo1234` | Seed user password |
| `LOG_LEVEL` | `info` | Pino level |

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | API + worker + Next.js dashboard |
| `npm run dev:backend` / `dev:frontend` | Run one side |
| `npm run build` | TypeScript build + Next production build |
| `npm run typecheck` | Type-check both workspaces |
| `npm run db:push` | Apply the Prisma schema |
| `npm run db:generate` | Regenerate Prisma client |
| `npm run seed` | Demo user/senders/emails |
| `npm run loadtest` | Schedule 1000 emails for the same minute |
| `npm run infra:up` / `infra:down` / `infra:reset` | Docker Compose helpers |

---

## Design notes & trade-offs

- **Why BullMQ delayed jobs instead of a DB poller?** Redis already stores the next-run timestamp and wakes the worker exactly once, even after a restart. No cron, no polling loop, no duplicate wake-ups.
- **Why a custom Redis limiter?** BullMQ's limiter is global per queue. The assignment requires per-sender quotas, so the atomic Lua counter is keyed by sender + hour. The global cap is handled in the same script, avoiding partial consumption.
- **Ordering under throttling is approximate.** BullMQ does not guarantee strict FIFO when jobs are re-delayed. Reserved per-window slots preserve the order in which jobs hit the limit, which is close to insertion order; strict global ordering would require a single serialized lane and would needlessly cap throughput.
- **SMTP failure consumes quota.** The counter is consumed before the send attempt. A retry therefore uses a second slot. This is conservative (it protects the SMTP provider) and easy to reason about; the alternative is refunding on failure, which can cause retry storms.
- **At-most-once gap.** If the process dies after Ethereal accepts the message but before PostgreSQL is updated, a retry can duplicate the email. Closing that gap requires a provider-side idempotency key (Ethereal has none) or a transactional outbox with acknowledgement — out of scope for the assignment, documented here.
- **Elasticsearch is optional at runtime.** Indexing/search failures never break scheduling; the API falls back to SQL and the UI labels the source.
- **Slack tokens are stored in PostgreSQL** for the demo. In production they should be encrypted with a KMS/managed secret and rotated.
- **Ethereal accounts are created on demand** and stored with their SMTP credentials, which is exactly how a multi-sender system models per-identity SMTP.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| API exits with Prisma `P1001` | PostgreSQL is not running/healthy: `docker compose ps`, check `DATABASE_URL` |
| `ECONNREFUSED 6379` | Redis is not running: `docker compose up -d redis` |
| Search badge shows `PostgreSQL` | Elasticsearch is down or `ELASTICSEARCH_ENABLED=false`; scheduling still works |
| Google button says not configured | Add `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, restart the API |
| Email login fails | Run `npm run seed` to create `demo@reachinbox.ai` / `demo1234`, or sign up with a new email |
| Slack connect redirects with `not_configured` | Add Slack credentials + redirect URL, restart the API |
| Sender creation fails | Ethereal needs internet access; retry |
| Emails stay `RESCHEDULED` | Hourly quota is full — wait for the next window, or raise `MAX_EMAILS_PER_HOUR_PER_SENDER` |
| Next build cache weirdness | Delete `.next` and rebuild |

---

## Demo checklist

1. Sign in with Google, or log in with `demo@reachinbox.ai` / `demo1234`.
2. Create a sender (real Ethereal inbox) on the Compose page.
3. Schedule an email 1–2 minutes ahead.
4. Watch it in **Scheduled**, then **Sent** with an Ethereal preview link.
5. Open `/admin/queues` and inspect delayed/active/completed jobs.
6. Connect Slack, send a test message.
7. Set the per-sender quota to 2, restart, schedule 3 emails → the third triggers a live Slack alert and moves to `RESCHEDULED`.
8. Run `npm run loadtest` and watch BullMQ + quota usage under load.
9. Restart the API mid-queue → delayed jobs resume, sent emails are not re-sent.
