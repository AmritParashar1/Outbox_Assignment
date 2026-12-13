#!/bin/sh
set -e

# Wait for Postgres and apply the Prisma schema. Uses process.env directly,
# so no .env file is required in production.
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "Applying Prisma schema..."
  attempt=1
  until (cd /app/backend && npx prisma db push --skip-generate); do
    echo "Database not ready (attempt ${attempt}/12), retrying in 5s..."
    attempt=$((attempt + 1))
    if [ "$attempt" -gt 12 ]; then
      echo "Could not reach the database after 12 attempts; starting anyway."
      break
    fi
    sleep 5
  done
fi

if [ "${SEED_DEMO:-false}" = "true" ]; then
  echo "Seeding demo data..."
  (cd /app && npx tsx backend/src/scripts/seed.ts) || echo "Seed failed (continuing)."
fi

echo "Starting backend on :4000 and frontend on :${PORT:-3000}"
(cd /app && node backend/dist/index.js) &
BACKEND_PID=$!

cd /app/frontend && exec npx next start -p "${PORT:-3000}"
