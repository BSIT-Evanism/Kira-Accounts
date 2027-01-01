# Integrating Kira Sign-In with Automatic Folio Fallback

This guide explains how consuming apps (`forms-kira`, `booking-kira`, and future Kira apps) should authenticate against `https://accounts.kira.pics` while falling back cleanly to `https://portfolio.kira.pics` ("the folio") if `accounts.kira.pics` is down — without ever creating duplicate user accounts.

---

## 1. Recommended Approach

**Register two `genericOAuth` providers — `kira` (primary: `accounts.kira.pics`) and `kira-folio` (fallback: `portfolio.kira.pics`) — paired with:**

1. **Pre-flight server selection via `@accounts-kira/kira-login`**: When a user clicks **Continue with Kira**, a lightweight server endpoint calls `resolver.resolve()` to choose `"kira"` or `"kira-folio"` (or returns `503` if both are down). Once chosen, the entire OAuth round-trip (authorize redirect, callback, token exchange, UserInfo, `iss` check, and JWKS verification) stays pinned to that provider.
2. **Symmetric sibling-`sub` reconciliation in `getUserInfo`**: Because both servers share one database, one `BETTER_AUTH_SECRET`, and identical `sub` values for every user, after Better Auth cryptographically verifies the `id_token` (signature via JWKS, `iss`, `aud`, `nonce`), `getUserInfo` checks whether the local `account` table already has a row for the *other* Kira `providerId` with the same `accountId = sub`. If so, it idempotently inserts the current `providerId` row for that same `userId` before `handleOAuthUserInfo` runs.
3. **Trusted account linking (with Better Auth's secure default `requireLocalEmailVerified: true`)**: Add both `"kira"` and `"kira-folio"` to `account.accountLinking.trustedProviders` so first-time Kira sign-in links cleanly to existing verified email+password or Google accounts. **Do not** set `requireLocalEmailVerified: false` — doing so enables account pre-hijacking (an attacker registers the victim's email with a password without verifying it, and when the victim later signs in with Kira, implicit linking attaches the victim's Kira identity to the attacker-controlled password account). Existing Kira users switching between `kira` and `kira-folio` are matched by `sub` via sibling-`sub` reconciliation, so keeping `requireLocalEmailVerified: true` never blocks fallback for them.
4. **Retryable per-provider UserInfo discovery**: Each provider gets its own UserInfo fetcher that does **not** permanently cache a failed discovery fetch.

### Why this approach (and not a single dynamic provider)

- Better Auth's `genericOAuth` binds one static `discoveryUrl`, one `issuer`, one `jwks`, one `authorizationUrl`, and one `tokenUrl` per `providerId` at initialization time, and `callback.mjs` checks `iss !== provider.issuer` against that single string. Supporting two issuers under one `providerId` would require abandoning `genericOAuth` and maintaining custom OAuth2/OIDC state, token exchange, nonce, and JWKS verification code in every consuming app.
- Using two `genericOAuth` entries (`kira` + `kira-folio`) keeps 100% of Better Auth's built-in PKCE, OIDC `nonce` binding, RFC 9207 `iss` validation, and JWKS `id_token` verification, preserves every existing `providerId: "kira"` row in `forms-kira`, and solves every edge case of the two-account problem (including changed email and unverified email) in ~20 lines of code.

---

## 2. Evidence from Better Auth Source (The Two-Account Analysis)

All line references below are from the installed Better Auth `1.7.10` in `forms-kira`:
`forms-kira/packages/auth/node_modules/better-auth/dist/` and `forms-kira/packages/auth/src/index.ts`.

### A. Static `discoveryUrl` and per-provider issuer/JWKS binding

- **`dist/plugins/generic-oauth/index.mjs:81-120` & `297-313`**: `buildProviders` runs in `init` (`297`), calls `fetchDiscovery(c.discoveryUrl, ...)` once per config entry (`90`), and closes over `authorizationUrl`, `tokenUrl`, `userInfoUrl`, `issuer`, and `idTokenConfig` (`jwks: createRemoteJWKSet(jwksUrl)`, `issuer: discovered.issuer`, `audience: c.clientId`). If startup discovery fails, the provider is queued in `genericOAuthPendingDiscovery` (`299`) and retried lazily in a `before` hook (`276-288`, `307-312`) only until it succeeds once.
- **`dist/api/routes/callback.mjs:95-100`**: On callback, Better Auth enforces `if (iss && provider.issuer && iss !== provider.issuer) throw redirectOnError(OAUTH_CALLBACK_ERROR_CODES.ISSUER_MISMATCH)`.
- **`dist/plugins/generic-oauth/index.mjs:222-229`**: `provider.getUserInfo` verifies `oauthTokens.idToken` via `verifyProviderIdToken(provider, oauthTokens.idToken, expectedIdTokenNonce)` against that provider's `idTokenConfig` **before** invoking the custom `c.getUserInfo(oauthTokens)`.

### B. `forms-kira` caches the UserInfo URL once (even on failure)

- **`forms-kira/packages/auth/src/index.ts:132-160`**: `createKiraUserInfoFetcher(discoveryUrl)` closes over a single `discoveryUrl` and sets `discoveryAttempted = true` on line `139` before calling `fetch(discoveryUrl)`. If that first fetch fails (`!response.ok` or throws), `cachedUserInfoUrl` remains `undefined` and it never retries for the lifetime of the process.
- **`forms-kira/packages/auth/src/index.ts:227-244`**: `forms-kira` registers a single `genericOAuth` provider (`providerId: "kira"`) with static `discoveryUrl: kiraDiscoveryUrl` and `overrideUserInfo: true`.

### C. Same `sub` from a second `providerId` (`kira` vs `kira-folio`)

- **`dist/oauth2/account-key.mjs:14-27`** & **`dist/plugins/generic-oauth/index.mjs:142-149`**: For OIDC discovery providers, Better Auth derives the account key `{ providerId: provider.id, accountId: profile.sub }`.
- **`dist/oauth2/link-account.mjs:80-83`** & **`dist/db/internal-adapter.mjs:557-567`**: `handleOAuthUserInfo` looks up the existing owner via `findAccountOwnerByKey({ providerId: account.providerId, accountId: account.accountId })`, querying `account` with **both** `providerId` and `accountId`.
- **Result**: When an existing `kira` user signs in through `kira-folio` with the exact same `sub`, `findAccountOwnerByKey({ providerId: "kira-folio", accountId: sub })` returns `null`. Better Auth does **not** match across different `providerId`s by `sub`. It falls through to `findUserByEmail(userInfo.email.toLowerCase(), { includeAccounts: true })` (`dist/oauth2/link-account.mjs:119`).

### D. What happens in each scenario with naive account linking alone

| Scenario (existing `kira` user signs in via `kira-folio`) | What Better Auth does without sibling-`sub` reconciliation | Source evidence |
| --- | --- | --- |
| **Same `sub`, same email, both verified** | `findAccountOwnerByKey` misses → `findUserByEmail` finds existing user → implicit linking creates a second `account` row (`kira-folio`, `sub`) on the same `userId`. Works. | `dist/oauth2/link-account.mjs:119-169` |
| **Same `sub`, changed email** | `findAccountOwnerByKey` misses (different `providerId`) AND `findUserByEmail(newEmail)` misses (local `user` still has `oldEmail`) → enters `else` branch and **creates a second duplicate `user` row** with `newEmail`. Worse: when `accounts.kira.pics` recovers and the user signs in via `kira` (`overrideUserInfo: true`), `updateUser(user1.id, { email: newEmail })` collides with `user.email`'s `UNIQUE` constraint. | `dist/oauth2/link-account.mjs:80-83`, `119-125`, `238-247`, `256-298`; `forms-kira/packages/db/src/schema/auth.ts:6` |
| **Same `sub`, unverified provider email** | Blocked with `?error=account_not_linked` unless `"kira-folio"` is in `trustedProviders` (`!isTrustedProvider && !userInfo.emailVerified`). | `dist/oauth2/link-account.mjs:135`, `139-144`; `dist/api/routes/callback.mjs:193-195` |
| **Same `sub`, unverified local email** | `requireLocalEmailVerified` defaults to `true` (`accountLinking?.requireLocalEmailVerified ?? true`). Even when `"kira-folio"` IS in `trustedProviders` and the provider says `emailVerified: true`, Better Auth rejects email-based implicit linking with `?error=account_not_linked`. **Keep this default (`true`)** — setting `requireLocalEmailVerified: false` allows account pre-hijacking (an attacker pre-registers the victim's email unverified with a password, then the victim's Kira sign-in links into the attacker's account). Sibling-`sub` reconciliation resolves returning Kira users by `sub` directly without weakening this guard. | `dist/oauth2/link-account.mjs:136`, `139-144`; `forms-kira/packages/auth/src/index.ts:249-254` |

### E. How sibling-`sub` reconciliation eliminates every failure mode

In `dist/api/routes/callback.mjs:121-191`, `provider.getUserInfo(...)` runs **after** `verifyProviderIdToken` succeeds (`dist/plugins/generic-oauth/index.mjs:224-228`) and **before** `handleOAuthUserInfo` (`callback.mjs:172`).

When `requireIdTokenVerification: true` is set on both `kira` and `kira-folio` (`dist/plugins/generic-oauth/index.mjs:125-131`) and `getUserInfo` requires `tokens.idToken` to be present:

1. `sub` is cryptographically verified against the provider's JWKS, `iss`, `aud`, and `nonce`.
2. `reconcileSiblingKiraAccount(db, currentProviderId, siblingProviderId, sub)` checks if `(currentProviderId, sub)` exists. If not, and `(siblingProviderId, sub)` exists for `userId`, it inserts `(currentProviderId, sub, userId)` idempotently.
3. `handleOAuthUserInfo` then calls `findAccountOwnerByKey({ providerId: currentProviderId, accountId: sub })` (`dist/oauth2/link-account.mjs:80`), immediately finds `userId` and the linked account, skips the email-based linking gate completely, updates tokens (`223`), and syncs the changed email/profile via `overrideUserInfo: true` (`238-252`).
4. Because it runs symmetrically for both `kira` → `kira-folio` and `kira-folio` → `kira`, a user whose very first sign-in happens during an outage also merges seamlessly once `accounts.kira.pics` recovers.

---

## 3. Exact Integration Steps

### Shared Prerequisite: Register Redirect URIs in Kira OAuth Admin

In `https://accounts.kira.pics/admin/oauth` (or `portfolio.kira.pics` admin — same database):

- **`forms-kira` client**: keep `https://forms.kira.pics/api/auth/callback/kira` and **add** `https://forms.kira.pics/api/auth/callback/kira-folio` (plus local dev equivalents if used).
- **`booking-kira` client**: create or update the OAuth client with both:
  - `https://booking.kira.pics/api/auth/callback/kira` (or `https://<booking-server-origin>/api/auth/callback/kira` matching `BETTER_AUTH_URL`)
  - `https://booking.kira.pics/api/auth/callback/kira-folio`

### Shared Helper Pattern: Sibling-`sub` Reconciliation

Add this helper inside the consuming app's `@<app>/auth` package (using its existing Drizzle `db` and `account` table):

```ts
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";

async function reconcileSiblingKiraAccount(
  db: Database,
  currentProviderId: "kira" | "kira-folio",
  siblingProviderId: "kira" | "kira-folio",
  sub: string
): Promise<void> {
  const existing = await db
    .select({ id: account.id })
    .from(account)
    .where(
      and(
        eq(account.providerId, currentProviderId),
        eq(account.accountId, sub)
      )
    )
    .limit(1);

  if (existing.length > 0) {
    return;
  }

  const sibling = await db
    .select({ userId: account.userId })
    .from(account)
    .where(
      and(
        eq(account.providerId, siblingProviderId),
        eq(account.accountId, sub)
      )
    )
    .limit(1);

  const owner = sibling[0];
  if (!owner) {
    return;
  }

  await db
    .insert(account)
    .values({
      accountId: sub,
      id: randomUUID(),
      providerId: currentProviderId,
      userId: owner.userId,
    })
    .onConflictDoNothing();
}
```

> **Note on concurrent first-time callbacks:** Neither `forms-kira` nor `booking-kira` currently has a unique index on `(provider_id, account_id)`, and Better Auth's `findAccountOwnerByKey` throws if two rows share `(providerId, accountId)` (`dist/db/internal-adapter.mjs:569`). Adding a unique index on `account(provider_id, account_id)` in each consuming app's next migration makes `onConflictDoNothing()` race-proof.

---

### A. `forms-kira` Exact Steps

1. **Add `@accounts-kira/kira-login`** (publish or vendor `packages/kira-login/src/index.ts` — it has zero dependencies — into `forms-kira/packages/auth/src/kira-login.ts`).
2. **Update `forms-kira/apps/web/.env.schema` and `forms-kira/apps/web/src/services.ts`**:
   - Change default `KIRA_OIDC_DISCOVERY_URL` to `https://accounts.kira.pics/api/auth/.well-known/openid-configuration`.
   - Add optional `KIRA_FOLIO_OIDC_DISCOVERY_URL` defaulting to `https://portfolio.kira.pics/api/auth/.well-known/openid-configuration` and `KIRA_ACCOUNTS_HEALTH_URL` defaulting to `https://accounts.kira.pics/healthz`.
   - Create a module-level singleton resolver in `services.ts`:
     ```ts
     export const kiraLoginResolver = createKiraLoginResolver({
       primary: {
         discoveryUrl: resolvedEnv.KIRA_OIDC_DISCOVERY_URL,
         healthUrl: resolvedEnv.KIRA_ACCOUNTS_HEALTH_URL,
       },
       fallback: {
         discoveryUrl: resolvedEnv.KIRA_FOLIO_OIDC_DISCOVERY_URL,
       },
     });
     ```
3. **Update `forms-kira/packages/auth/src/index.ts`**:
   - Fix `createKiraUserInfoFetcher(discoveryUrl)` so it only caches `cachedUserInfoUrl` when `typeof doc.userinfo_endpoint === "string"` (do **not** set `discoveryAttempted = true` on failed fetches).
   - Require `tokens.idToken` in `getUserInfo` and call `reconcileSiblingKiraAccount(database, currentProviderId, siblingProviderId, userInfo.sub)` before returning `userInfo`.
   - Register **two** entries in `genericOAuth({ config: [...] })`:
     - `providerId: "kira"` → `discoveryUrl: kiraDiscoveryUrl`, `requireIdTokenVerification: true`, `overrideUserInfo: true`, `pkce: true`, `authentication: "basic"`, `scopes: ["openid", "profile", "email"]`
     - `providerId: "kira-folio"` → `discoveryUrl: kiraFolioDiscoveryUrl`, same client ID/secret, `requireIdTokenVerification: true`, `overrideUserInfo: true`, `pkce: true`, `authentication: "basic"`, `scopes: ["openid", "profile", "email"]`
   - Update `account.accountLinking` (keep Better Auth's secure default `requireLocalEmailVerified: true`; do **not** set it to `false`, as that would allow account pre-hijacking):
     ```ts
     account: {
       accountLinking: {
         enabled: true,
         trustedProviders: ["kira", "kira-folio"],
       },
     },
     ```
4. **Add a server endpoint `forms-kira/apps/web/src/pages/api/auth/kira-provider.ts`**:
   - `GET /api/auth/kira-provider` calls `await kiraLoginResolver.resolve()`:
     - If `res.status === "ok"`: returns `200` with `{ providerId: res.providerId, server: res.server }` (`Cache-Control: no-store`).
     - If `res.status === "unavailable"`: returns `503` with `{ error: "Kira sign-in is temporarily unavailable. Please try again shortly or sign in with email." }`.
5. **Update `forms-kira/apps/web/src/components/SignInForm.astro` and `SignUpForm.astro`**:
   - In the `#kira-oauth-button` click handler, `fetch("/api/auth/kira-provider")` first.
   - If `!response.ok`, display the returned error in `#form-error` and re-enable the button.
   - Otherwise, pass the returned `providerId` (`"kira"` or `"kira-folio"`) to `authClient.signIn.social({ provider: providerId, callbackURL: targetReturnTo, errorCallbackURL: ... })`.

---

### B. `booking-kira` Exact Steps

`booking-kira` currently has email/password + Google (`booking-kira/packages/auth/src/index.ts:66-79`) and no Kira OAuth yet. Its Better Auth instance lives in `booking-kira/apps/server/src/services.ts` and is mounted on Elysia at `/api/auth/*` (`booking-kira/apps/server/src/index.ts:44-50`).

1. **Add `@accounts-kira/kira-login`** (vendor or depend on `packages/kira-login/src/index.ts`).
2. **Add env vars to `booking-kira/apps/server/.env.schema`**:
   - `KIRA_OAUTH_CLIENT_ID` (`@required=false`)
   - `KIRA_OAUTH_CLIENT_SECRET` (`@required=false`)
   - `KIRA_OIDC_DISCOVERY_URL=https://accounts.kira.pics/api/auth/.well-known/openid-configuration` (`@required=false @type=url @sensitive=false`)
   - `KIRA_FOLIO_OIDC_DISCOVERY_URL=https://portfolio.kira.pics/api/auth/.well-known/openid-configuration` (`@required=false @type=url @sensitive=false`)
   - `KIRA_ACCOUNTS_HEALTH_URL=https://accounts.kira.pics/healthz` (`@required=false @type=url @sensitive=false`)
3. **Update `booking-kira/packages/auth/src/index.ts`**:
   - Extend `AuthConfig` with the five `KIRA_*` fields.
   - When `KIRA_OAUTH_CLIENT_ID` and `KIRA_OAUTH_CLIENT_SECRET` are set, append `genericOAuth({ config: [kiraPrimary, kiraFolio] })` to `plugins` alongside `admin(...)`, using the exact same `requireIdTokenVerification: true`, `pkce: true`, `authentication: "basic"`, `scopes: ["openid", "profile", "email"]`, `overrideUserInfo: true`, retryable UserInfo fetcher, and `reconcileSiblingKiraAccount` helper as `forms-kira`.
   - Update `account.accountLinking`: add `"kira"` and `"kira-folio"` to `trustedProviders` (`["google", "kira", "kira-folio"]`) and keep `requireLocalEmailVerified: true`, as for `forms-kira`, before enabling Kira sign-in.
4. **Expose provider resolution in `booking-kira/apps/server/src/index.ts` and `services.ts`**:
   - Create a singleton `kiraLoginResolver` in `services.ts`.
   - Add `GET /api/auth/kira-provider` on the Elysia app (before `.all("/api/auth/*", ...)` so it isn't intercepted by Better Auth) returning `{ providerId, server }` on `200` or `{ error }` on `503` with `Cache-Control: no-store`.
5. **Add "Continue with Kira" to `booking-kira/apps/web/src/components/SignInForm.astro` and `SignUpForm.astro`**:
   - On click, fetch `${PUBLIC_SERVER_URL}/api/auth/kira-provider` (with `credentials: "include"` if cross-origin), handle `503` cleanly in `#form-error`, and call `authClient.signIn.social({ provider: providerId, callbackURL: targetCallback })`.

---

## 4. Rollout Order

Follow this sequence strictly so no sign-in breaks during cutover:

1. **Deploy `accounts.kira.pics` first** (with the same `DATABASE_URL` and `BETTER_AUTH_SECRET` as `portfolio.kira.pics`, Google redirect URI `https://accounts.kira.pics/api/auth/callback/google`, and DNS live). Verify `GET https://accounts.kira.pics/healthz` returns `200` and `GET https://accounts.kira.pics/api/auth/.well-known/openid-configuration` advertises `"issuer": "https://accounts.kira.pics/api/auth"`.
2. **Register fallback redirect URIs** in Kira OAuth admin: add `/api/auth/callback/kira-folio` to `forms-kira`'s client and create `booking-kira`'s client with both `/api/auth/callback/kira` and `/api/auth/callback/kira-folio`.
3. **Roll out `forms-kira`** with both `kira` (`accounts.kira.pics`) and `kira-folio` (`portfolio.kira.pics`), `kira-login`, and sibling-`sub` reconciliation. Verify existing `forms-kira` users sign in seamlessly via `accounts.kira.pics`.
4. **Roll out `booking-kira`** with the same dual-provider + `kira-login` setup.
5. **Keep the folio's OAuth endpoints live** as the warm fallback. Do not remove them until a separate high-availability plan replaces the folio fallback.

---

## 5. Testing a Simulated Outage

Run these checks in staging or locally before production cutover:

1. **Healthy path**:
   - Point `KIRA_ACCOUNTS_HEALTH_URL` and `KIRA_OIDC_DISCOVERY_URL` at a running `accounts-kira` instance and `KIRA_FOLIO_OIDC_DISCOVERY_URL` at a running folio instance (sharing Postgres and `BETTER_AUTH_SECRET`).
   - Sign in on `forms-kira` → confirm `GET /api/auth/kira-provider` returns `{"providerId":"kira","server":"primary"}`, browser redirects to `accounts.kira.pics`, and callback lands on `/api/auth/callback/kira`.
2. **Simulated primary outage (503 / stopped server / timeout)**:
   - Stop `accounts-kira` (or block traffic to its port / return `503` on `/healthz`).
   - Wait for `unhealthyTtlMs` (or restart/reset cache if testing immediately).
   - Click **Continue with Kira** again → confirm `GET /api/auth/kira-provider` returns `{"providerId":"kira-folio","server":"fallback"}` within ~2 s, browser redirects to `portfolio.kira.pics`, and callback lands on `/api/auth/callback/kira-folio`.
   - Confirm the user lands in the **exact same local `user.id`** (check `SELECT id, email FROM "user"` and `SELECT provider_id, account_id, user_id FROM account` — 1 user row, 2 account rows with the same `user_id` and `account_id`).
3. **Changed email during outage**:
   - Update the user's email in Kira while signed out of `forms-kira`.
   - Keep `accounts-kira` down and sign in via `kira-folio`.
   - Confirm **no second `user` row** is created and the existing `user.email` is updated to the new address.
4. **4xx must NOT trigger fallback**:
   - Trigger a failed login / wrong password or cancel consent on `accounts.kira.pics` (or have `/healthz` return `404`).
   - Confirm the resolver still selects `providerId: "kira"` and never routes to `portfolio.kira.pics`.
5. **Recovery**:
   - Bring `accounts-kira` back up.
   - Wait > `unhealthyTtlMs` (10 s default).
   - Click **Continue with Kira** → confirm `GET /api/auth/kira-provider` returns `{"providerId":"kira","server":"primary"}` again.
6. **Both servers down**:
   - Stop both `accounts-kira` and the folio OAuth server.
   - Confirm `GET /api/auth/kira-provider` returns `503` and the login form shows a clear error message instead of redirecting to a broken page.
