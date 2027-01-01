# accounts.kira.pics

Standalone OAuth 2.1 / OpenID Connect provider and account frontend for Kira (`https://accounts.kira.pics`). It signs people in to Kira's apps (`forms.kira.pics`, `booking.kira.pics`, and so on) while sharing the same Postgres database and `BETTER_AUTH_SECRET` as Kira's portfolio app ("the folio", `https://portfolio.kira.pics`).

If `accounts.kira.pics` is down, consuming apps can fall back to the OAuth server running inside `https://portfolio.kira.pics` using `packages/kira-login` (see [docs/INTEGRATION.md](docs/INTEGRATION.md)).

## Fallback limits

- **The fallback covers `accounts.kira.pics` being down — it does NOT cover the shared Postgres database being down.** If the shared database is unavailable, both `accounts.kira.pics` and `portfolio.kira.pics` will fail to authenticate users.
- Session cookies are host-only (no `.kira.pics` cookie domain). Someone signed in on `accounts.kira.pics` may need to sign in again when a consuming app falls back to `portfolio.kira.pics`.
- Never generate, push, or run database migrations from this repository. The shared Postgres schema is owned by `Kira-v2`.

## Local setup

Requirements: Bun `1.4.3`, Node.js, and a disposable local Postgres instance with Kira-v2 migrations applied.

1. Install dependencies and generate Varlock env types:

   ```bash
   bun install
   ```

2. Create local `.env` files (ignored by git; never commit secrets) matching [apps/server/.env.schema](apps/server/.env.schema) and [apps/web/.env.schema](apps/web/.env.schema).
   - `apps/server`: runs on `http://127.0.0.1:3002`
   - `apps/web`: runs on `http://localhost:3003` (proxies `/healthz`, `/.well-known/*`, and `/api/*` to `http://127.0.0.1:3002`)

3. Run locally:

   ```bash
   bun run dev:server
   bun run dev:web
   ```

4. Run checks and tests:

   ```bash
   bun run check
   bun run check-types
   bun run --cwd apps/server test
   bun test packages/kira-login
   ```

## Environment variables

All runtime configuration is validated by Varlock via [apps/server/.env.schema](apps/server/.env.schema) and [apps/web/.env.schema](apps/web/.env.schema). No secrets are stored in `.env.schema`, the Dockerfile, or build arguments.

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | — | **Must be the exact same Postgres database as `portfolio.kira.pics`.** Never run migrations from this repo. |
| `BETTER_AUTH_SECRET` | Yes | — | **Must be the exact same value (32+ chars) as `portfolio.kira.pics`.** Encrypts shared JWKS signing keys and stored secrets; a different value breaks cross-server sign-in. |
| `PUBLIC_ORIGIN` | Container | `https://accounts.kira.pics` | Used by `scripts/start.sh` to derive `CORS_ORIGIN` and `BETTER_AUTH_URL`. |
| `BETTER_AUTH_URL` | Yes (server) | `${PUBLIC_ORIGIN}/api/auth` | OIDC issuer URL (`https://accounts.kira.pics/api/auth`). |
| `CORS_ORIGIN` | Yes (server) | `${PUBLIC_ORIGIN}` | Allowed browser origin (`https://accounts.kira.pics`). |
| `PROFILE_ORIGIN` | No | `https://portfolio.kira.pics` | Base URL for `https://kira.pics/profile` claims and relative `picture` URLs. Must never point at `accounts.kira.pics`. |
| `PORT` | No | `3000` (container) / `3002` (server dev) | Public HTTP port for Next.js in the single container. The internal API always binds `127.0.0.1:3002`. |
| `ADMIN_EMAILS` | No | — | Comma-separated verified owner emails granted full staff permissions (including `oauth.manage`). |
| `GOOGLE_CLIENT_ID` | No | — | Google OAuth client ID. |
| `GOOGLE_CLIENT_SECRET` | No | — | Google OAuth client secret. |
| `RESEND_API_KEY` | No | — | Resend API key for 6-digit OTP and existing-account alert emails. |
| `RESEND_FROM_EMAIL` | No | `Kira <noreply@updates.kira.pics>` | Sender address for transactional auth emails. |
| `NEXT_PUBLIC_SERVER_URL` | Yes (web) | `/api` (container) | Browser API base path; `/api` proxies through Next.js to `127.0.0.1:3002`. |
| `NEXT_PUBLIC_PROFILE_ORIGIN` | No | `https://portfolio.kira.pics` | Public portfolio link origin shown on `/`. |

## Container architecture

[Dockerfile](Dockerfile) builds a single non-root (`node`) container run by [scripts/start.sh](scripts/start.sh):

- Next.js (`apps/web`) listens publicly on `0.0.0.0:${PORT:-3000}` and proxies `/healthz`, `/.well-known/*`, and `/api/*` to the internal Elysia server.
- Elysia (`apps/server`) listens only on `127.0.0.1:3002` and reads the visitor IP for rate limiting from `cf-connecting-ip` (set by Cloudflare), then `x-forwarded-for` / `x-real-ip`.
- If either process exits, `scripts/start.sh` terminates the other and exits non-zero so the host restarts the container.
- Docker `HEALTHCHECK` probes `http://127.0.0.1:${PORT:-3000}/healthz`, which verifies Postgres connectivity through the web proxy.
- Deployable locally via [docker-compose.yml](docker-compose.yml) or on CapRover via [captain-definition](captain-definition).

## Launch checklist (in order)

1. **Match shared secrets**: Copy the exact `DATABASE_URL` and `BETTER_AUTH_SECRET` from `portfolio.kira.pics` into the `accounts.kira.pics` runtime environment. Do not generate a new `BETTER_AUTH_SECRET`.
2. **Register Google redirect URI**: In Google Cloud Console, add `https://accounts.kira.pics/api/auth/callback/google` to the OAuth client's authorized redirect URIs.
3. **Configure DNS & TLS**: Point `accounts.kira.pics` to your host (e.g., CapRover) and enable HTTPS.
4. **Deploy the container**: Pushing to `main` builds the image in GitHub Actions. Deploy it with `scripts/caprover-ssh-deploy.sh`; see [docs/DEPLOY.md](docs/DEPLOY.md). Runtime variables live in CapRover (never in build args).
5. **Verify live endpoints**:
   - `curl -fsS https://accounts.kira.pics/healthz` returns `{"ok":true}` (HTTP 200).
   - `curl -fsS https://accounts.kira.pics/.well-known/openid-configuration` advertises `"issuer":"https://accounts.kira.pics/api/auth"`, `authorization_endpoint`, `token_endpoint`, `jwks_uri`, and `userinfo_endpoint`.
   - Open `https://accounts.kira.pics/login` in a browser and confirm sign-in works.
6. **Switch consuming apps**: Only after step 5 passes, roll out `packages/kira-login` and the dual-issuer configuration in `forms.kira.pics`, `booking.kira.pics`, and other apps following [docs/INTEGRATION.md](docs/INTEGRATION.md).
