# Status

## Module 1: Foundation and server

- [x] **Workspace scaffold** — Root `package.json` (Kira-v2 catalog versions: `better-auth@1.7.29`, `@better-auth/oauth-provider@1.7.29`, `drizzle-orm@1.0.0-rc.6`, etc.), Turborepo, Biome/Ultracite, `@accounts-kira/config`, `.gitignore` (ignores `.env*` except `.env.schema`), Varlock `.env.schema` files, and package manifests/configs for `packages/{db,auth,email}` and `apps/{server,web}`.
- [x] **`packages/db`, `packages/auth`, `packages/email`** — Schema subset (`auth`, `bentoPage`, `staffGrant`, `staffAuditLog` — no migration scripts or `drizzle-kit`), Drizzle client, Better Auth + OAuth 2.1 provider resolving `picture` and `https://kira.pics/profile` against `PROFILE_ORIGIN`, host-only cookies, `x-forwarded-for` / `x-real-ip` client IP forwarding for rate limiting, disabled paths, signup/Google-linking guards, and Resend email templates.
- [x] **`apps/server`** — Elysia server (`createServerApp` + `index.ts`) mounting only `/`, `/healthz`, `/api/auth/*`, `.well-known/*`, `/api/oauth/consent-context`, `/api/account/apps*`, and `/api/admin/oauth-clients*`.

## Module 4: Cookie fix, container, deploy files, README

- [x] **Multi-cookie HTTP fix** — Ported `apps/server/src/response-cookies.ts` (`keepEveryCookie`) and `apps/server/test/response-cookies.test.ts` from Kira-v2, and wired `keepEveryCookie` into `/api/auth/*` in `apps/server/src/app.ts` so `@elysiajs/node` preserves all `Set-Cookie` headers alongside CORS headers.
- [x] **Single-container & deploy files** — Added `Dockerfile` (non-root `node` user, `--frozen-lockfile`, no secrets in image layers or build args, `HEALTHCHECK` on `/healthz`, `NODE_OPTIONS="--max-old-space-size=4096"` on `next build`, built by GitHub Actions), `.dockerignore`, `scripts/start.sh` (web on `0.0.0.0:${PORT:-3000}`, server on `127.0.0.1:3002`, exits if either dies, never runs migrations), `captain-definition`, and `docker-compose.yml`. Updated `bun.lock` so `bun install --frozen-lockfile` succeeds with `packages/kira-login`.
- [x] **README** — Documented overview, fallback limits (covers `accounts.kira.pics` being down, not the shared Postgres database being down), local setup, environment variable table, container architecture, and ordered launch checklist.

### Verified (real results)

- `bun install --frozen-lockfile --ignore-scripts`: exited 0 (`Checked 324 installs across 447 packages`).
- `bash -n scripts/start.sh`: exited 0.
- `docker compose config --quiet`: exited 0 (`compose valid`).
- `bunx biome check apps/server`: Checked 13 files in 466ms, 0 errors.
- `bun run --cwd apps/server check-types`: `tsc --noEmit` exited 0.
- `bun run --cwd apps/server build`: `tsdown` succeeded in 132ms (7 files, 2.98 MB).
- `bun test --timeout 15000 apps/server/test/response-cookies.test.ts apps/server/test/server.test.ts` against `accounts_test` in `kira-qa-pg`: **7 pass, 0 fail, 127 expect() calls** in 1.35s (`response-cookies.test.ts` + all 6 OAuth/admin/revocation/two-issuer tests).

### Checked in a browser against the production build (without Docker)

- Sign-in, account home, app admin, consent at phone width, code + PKCE token exchange, ID token and UserInfo claims, revoking an app (consent and tokens deleted), and the outage page.
- Fallback with a real folio server on the same database and secret: accounts down picks `kira-folio`, the same client signs in there with the same `sub`, and both down returns `unavailable`.

### Not done / owner actions

- **Docker image build & container smoke test**: image not built, this Docker machine is too small (2 GB RAM / ~99% full disk; the build hit OOM during Next.js TypeScript checking and restarted the Docker daemon, so the build was stopped and not retried). Build and verify `Dockerfile` on a machine/host with more memory and disk before switching consuming apps.
- **Google sign-in and real emails**: not exercised; they need the production credentials.
- **Production launch**: follow the ordered checklist in `README.md` (match `DATABASE_URL` and `BETTER_AUTH_SECRET` to `portfolio.kira.pics`, add `https://accounts.kira.pics/api/auth/callback/google` in Google Cloud Console, configure DNS/TLS, deploy, verify `/healthz` + `/.well-known/openid-configuration` + `/login`, only then switch consuming apps).
