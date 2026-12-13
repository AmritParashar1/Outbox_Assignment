# Deployment guide

The app is packaged as **one Docker service**:

- **Frontend** — Next.js on port `3000` (public)
- **Backend API + BullMQ worker** — Express on port `4000` (internal)
- **Proxying** — Next.js rewrites `/api/*` and `/admin/*` to the backend, so the browser only needs one public URL and there are **no cross-domain cookie problems**
- **Migrations** — `docker-entrypoint.sh` runs `prisma db push` on startup (set `RUN_MIGRATIONS=false` to skip)
- **Optional demo data** — set `SEED_DEMO=true` to seed senders/emails on first boot

Files added for hosting:

- `Dockerfile` — multi-stage Node 24 image
- `docker-entrypoint.sh` — migrations + starts backend and frontend
- `docker-compose.yml` — full stack with `fullstack` profile
- `railway.json` — Railway build/health config
- `frontend/app/health/route.ts` — `/health` endpoint

---

## Option 0 — Frontend-only demo with mock data (easiest hosted link)

This is the recommended option if you only need a live, clickable demo for a portfolio or application. The entire UI runs in the browser and **no backend, database or Redis is required**.

In demo mode:

- Login, Google button, compose, Send Later, scheduled/sent lists, search, cancellation and Slack test all work
- Data is seeded and persisted in `localStorage`
- **No emails are actually sent**, and OAuth/Slack are simulated
- Demo credentials: `demo@reachinbox.ai` / `demo1234`
- The UI shows a small **Demo mode · mock data** badge

### Vercel

1. Import `https://github.com/AmritParashar1/Outbox_Assignment` into Vercel.
2. Set **Root Directory** to `frontend`.
3. Add environment variables for Production (and Preview):
   - `NEXT_PUBLIC_DEMO_MODE=true`
   - `NEXT_PUBLIC_API_URL=` (empty)
4. Deploy. `frontend/vercel.json` installs from the repo root and builds the workspace.

If Vercel cannot find files outside the root, enable "Include source files outside of the Root Directory" for the project (or use the Docker option below).

### Railway / Render / Fly (frontend-only container)

- Create a service from the same repo.
- Set the Dockerfile path to **`Dockerfile.demo`**.
- Expose port **`3000`**, health check `/health`.
- No Postgres/Redis services are needed.
- `NEXT_PUBLIC_DEMO_MODE=true` is baked into the image.

### Local demo mode

```bash
cd frontend
# add these two lines to .env.local
# NEXT_PUBLIC_DEMO_MODE=true
# NEXT_PUBLIC_API_URL=
npm run dev
```

Rebuild (`npm run build`) after changing these values, since `NEXT_PUBLIC_*` is compiled into the client bundle.

---

## Option A — Railway (full stack, real sending)

1. Push the repo (already on GitHub) and create a new **Railway project → Deploy from GitHub**.
2. Railway detects the root `Dockerfile`.
3. Add **PostgreSQL** and **Redis** from Railway's database catalog.
4. Set these variables on the app service:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Railway PostgreSQL connection string |
| `REDIS_URL` | Railway Redis connection string |
| `JWT_SECRET` | Long random string |
| `BACKEND_URL` | `https://<your-app>.up.railway.app` |
| `FRONTEND_URL` | Same as `BACKEND_URL` |
| `GOOGLE_REDIRECT_URI` | `https://<your-app>.up.railway.app/api/auth/google/callback` |
| `SLACK_REDIRECT_URI` | `https://<your-app>.up.railway.app/api/slack/callback` |
| `ELASTICSEARCH_ENABLED` | `false` for the simplest setup, or use an Elastic Cloud URL |
| `SEED_DEMO` | `true` for demo senders/emails on first boot |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional, for real Google login |
| `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET` | Optional, for real Slack OAuth |

5. Expose port **3000**. The health check is `/health`.
6. Open `https://<your-app>.up.railway.app` and sign in with `demo@reachinbox.ai` / `demo1234` (or Google if configured).

**Why one service?** The dashboard calls `/api` on the same origin, and Next.js proxies it to the backend in the container. Session cookies therefore work without cross-site workarounds. `SameSite=None; Secure` is also enabled in production for split deployments.

---

## Option B — Vercel (frontend) + Railway/Render (backend)

1. Deploy the backend with the root `Dockerfile` on Railway/Render and expose **both** `3000` and `4000`.
2. Deploy `frontend/` on Vercel with:
   - `NEXT_PUBLIC_API_URL=https://<backend-domain>`
3. Set on the backend:
   - `FRONTEND_URL=https://<vercel-domain>`
   - `BACKEND_URL=https://<backend-domain>`
   - `GOOGLE_REDIRECT_URI=https://<backend-domain>/api/auth/google/callback`
   - `SLACK_REDIRECT_URI=https://<backend-domain>/api/slack/callback`
   - `CORS` already allows the configured `FRONTEND_URL`
4. Cookies use `SameSite=None; Secure` in production, so cross-site login works over HTTPS.

---

## Option C — VPS with Docker Compose

```bash
git clone https://github.com/AmritParashar1/Outbox_Assignment.git
cd Outbox_Assignment

# Optional: set PUBLIC_URL and JWT_SECRET for OAuth redirects
export PUBLIC_URL=https://your-domain.com
export JWT_SECRET=$(node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")

docker compose --profile fullstack up -d --build
```

Then open `http://<vps-ip>:3000`.

The `fullstack` profile starts:

- app (frontend + backend + worker)
- PostgreSQL
- Redis (AOF)
- Elasticsearch

Use `PUBLIC_URL` for public OAuth redirect URIs and set `GOOGLE_CLIENT_ID` / `SLACK_CLIENT_ID` as environment variables if you need real OAuth.

---

## Notes

- **HTTPS is required in production** because session cookies are `Secure`.
- **Elasticsearch can be disabled** (`ELASTICSEARCH_ENABLED=false`); search then uses PostgreSQL, and the dashboard labels the source.
- **Slack and Google login** require real OAuth apps. Set the redirect URLs shown above in each provider's console.
- The demo video and screenshots in `docs/` are excluded from the Docker image.
