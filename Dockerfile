FROM oven/bun:1.4.3 AS builder
WORKDIR /app

# Copy workspace manifests first so dependency installs stay cached across deploys.
COPY package.json bun.lock ./
COPY apps/server/package.json apps/server/package.json
COPY apps/server/.env.schema apps/server/.env.schema
COPY apps/web/package.json apps/web/package.json
COPY apps/web/.env.schema apps/web/.env.schema
COPY packages/auth/package.json packages/auth/package.json
COPY packages/config/package.json packages/config/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/db/.env.schema packages/db/.env.schema
COPY packages/email/package.json packages/email/package.json
COPY packages/kira-login/package.json packages/kira-login/package.json
RUN mkdir -p apps/server/src apps/web/src packages/db/src \
    && bun install --frozen-lockfile --ignore-scripts --network-concurrency=4 --concurrent-scripts=1 --no-progress

COPY . .

# Schema-valid build-time placeholders scoped to the build command only;
# no secrets are baked into image layers or passed as build arguments.
RUN NEXT_PUBLIC_SERVER_URL=/api \
    NEXT_PUBLIC_PROFILE_ORIGIN=https://portfolio.kira.pics \
    SERVER_INTERNAL_URL=http://127.0.0.1:3002 \
    BETTER_AUTH_SECRET=build-placeholder-secret-not-for-production-use \
    BETTER_AUTH_URL=https://accounts.kira.pics/api/auth \
    CORS_ORIGIN=https://accounts.kira.pics \
    PROFILE_ORIGIN=https://portfolio.kira.pics \
    DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/kira \
    NEXT_TELEMETRY_DISABLED=1 \
    sh -c 'bun run env:generate && bun run --cwd apps/server build'

RUN NEXT_PUBLIC_SERVER_URL=/api \
    NEXT_PUBLIC_PROFILE_ORIGIN=https://portfolio.kira.pics \
    SERVER_INTERNAL_URL=http://127.0.0.1:3002 \
    NEXT_TELEMETRY_DISABLED=1 \
    NODE_OPTIONS="--max-old-space-size=4096" \
    sh -c 'cd apps/web && ./node_modules/.bin/next build'

FROM node:26.11.1-bookworm-slim AS runner
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    NEXT_PUBLIC_SERVER_URL=/api \
    NEXT_PUBLIC_PROFILE_ORIGIN=https://portfolio.kira.pics \
    SERVER_INTERNAL_URL=http://127.0.0.1:3002 \
    PUBLIC_ORIGIN=https://accounts.kira.pics \
    PROFILE_ORIGIN=https://portfolio.kira.pics \
    PORT=3000 \
    NEXT_TELEMETRY_DISABLED=1

COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/packages ./packages
COPY --from=builder --chown=node:node /app/scripts/start.sh ./scripts/start.sh
COPY --from=builder --chown=node:node /app/apps/server/package.json ./apps/server/package.json
COPY --from=builder --chown=node:node /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=builder --chown=node:node /app/apps/server/.env.schema ./apps/server/.env.schema
COPY --from=builder --chown=node:node /app/apps/server/dist ./apps/server/dist
COPY --from=builder --chown=node:node /app/apps/web/package.json ./apps/web/package.json
COPY --from=builder --chown=node:node /app/apps/web/.env.schema ./apps/web/.env.schema
COPY --from=builder --chown=node:node /app/apps/web/next.config.ts ./apps/web/next.config.ts
COPY --from=builder --chown=node:node /app/apps/web/tsconfig.json ./apps/web/tsconfig.json
COPY --from=builder --chown=node:node /app/apps/web/node_modules ./apps/web/node_modules
COPY --from=builder --chown=node:node /app/apps/web/.next ./apps/web/.next

RUN chmod +x /app/scripts/start.sh

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || '3000') + '/healthz').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["bash", "scripts/start.sh"]
