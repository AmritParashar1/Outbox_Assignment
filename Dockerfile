# Production build: backend + frontend in one image.
# Backend serves the API and BullMQ worker on :4000, Next.js on :3000.
# Next.js rewrites /api/* and /admin/* to the backend in the same container.

FROM node:24-alpine AS build
WORKDIR /app

COPY . .
RUN npm ci

# Empty API base URL means the browser talks to /api on the same origin,
# and Next.js proxies it to the backend. This avoids cross-domain cookies.
ENV NEXT_PUBLIC_API_URL=""
RUN npm run db:generate && npm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_PUBLIC_API_URL="" \
    PORT=3000

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/package-lock.json ./package-lock.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/backend ./backend
COPY --from=build /app/frontend ./frontend
COPY docker-entrypoint.sh ./docker-entrypoint.sh

RUN chmod +x /app/docker-entrypoint.sh

EXPOSE 3000 4000
CMD ["/app/docker-entrypoint.sh"]
