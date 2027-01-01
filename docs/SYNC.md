# Sync with Kira-v2 (the folio)

`accounts.kira.pics` shares the folio's production Postgres database and `BETTER_AUTH_SECRET`.
Because both servers read and write the same Better Auth and OAuth tables, these files must stay
in step with `Kira-v2`.

| File in `accounts-kira` | Copied / trimmed from `Kira-v2` | Notes |
| --- | --- | --- |
| `packages/db/src/schema/auth.ts` | `packages/db/src/schema/auth.ts` | Exact copy of auth, OAuth, JWKS, and rate-limit tables + `authRelations`. Never generate or run migrations here. |
| `packages/db/src/schema/bento.ts` | `packages/db/src/schema/bento.ts` | Trimmed to the `bentoPage` columns read for OIDC profile claims (`userId`, `avatarUrl`, `coserName`, `role`, `slug`). |
| `packages/db/src/schema/staff.ts` | `packages/db/src/schema/staff.ts` | Trimmed to `staffGrant` and `staffAuditLog`. |
| `packages/db/src/relations.ts`, `index.ts`, `config.ts` | `packages/db/src/{relations,index,config}.ts` | Same Drizzle `node-postgres` + relations-v2 setup. |
| `packages/auth/src/index.ts` | `packages/auth/src/index.ts` | Trimmed `@better-auth/expo` and invite hook; resolves `picture` and `https://kira.pics/profile` against `PROFILE_ORIGIN` instead of `CORS_ORIGIN`; host-only session cookies; same Better Auth + `@better-auth/oauth-provider` versions (`1.7.29`), disabled paths, rate limits, signup guards, and Google linking safeguards. |
| `packages/auth/src/email-guard.ts` | `packages/auth/src/email-guard.ts` | Exact copy. |
| `packages/auth/src/origins.ts` | `packages/auth/src/origins.ts` | Tightened to configured origins (plus localhost/127.0.0.1 in development). |
| `packages/auth/src/access.ts`, `permissions.ts` | `packages/auth/src/{access,permissions}.ts` | Same permission model (`oauth.manage`, `FIXED_PERMISSIONS`, roles). |
| `packages/email/src/*` | `packages/email/src/*` | OTP and existing-account alert templates + Resend sender; footer copy updated to `accounts.kira.pics`. |
| `apps/server/src/*` | `apps/server/src/{index,oauth-admin,staff-access,request-session,reports}.ts` | Mounted only the OAuth provider, healthz, account apps, and OAuth client admin routes; refactored into `createServerApp(...)` factory for two-issuer testing. |
