import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { createDb, type Database } from "@accounts-kira/db";
import {
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
  user,
} from "@accounts-kira/db/schema/auth";
import { bentoPage } from "@accounts-kira/db/schema/bento";
import { staffAuditLog } from "@accounts-kira/db/schema/staff";
import { and, eq, inArray } from "drizzle-orm";
import { createLocalJWKSet, type JSONWebKeySet, jwtVerify } from "jose";
import { createServerApp } from "../src/app";

const DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://postgres@127.0.0.1:55540/accounts_test";
const SHARED_SECRET =
  "test-shared-secret-between-accounts-and-folio-0123456789";
const PROFILE_ORIGIN = "https://portfolio.kira.pics";
const ADMIN_EMAIL = "owner@kira.test";

interface RunningServer {
  baseUrl: string;
  close: () => Promise<void>;
  issuer: string;
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function startApp(
  app: ReturnType<typeof createServerApp>["app"],
  port: number
): Promise<RunningServer> {
  return new Promise((resolve) => {
    app.listen({ hostname: "127.0.0.1", port }, (server) => {
      const baseUrl = `http://127.0.0.1:${port}`;
      resolve({
        baseUrl,
        close: async () => {
          await server.stop();
        },
        issuer: `${baseUrl}/api/auth`,
      });
    });
  });
}

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies
    .map((cookie) => cookie.split(";")[0]?.trim())
    .filter((pair): pair is string => Boolean(pair))
    .join("; ");
}

function mergeCookies(existing: string, response: Response): string {
  const jar = new Map<string, string>();
  for (const raw of [existing, extractCookieHeader(response)]) {
    for (const part of raw.split(";")) {
      const trimmed = part.trim();
      const eqIndex = trimmed.indexOf("=");
      if (eqIndex > 0) {
        jar.set(trimmed.slice(0, eqIndex), trimmed.slice(eqIndex + 1));
      }
    }
  }
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

function createPkcePair() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { challenge, verifier };
}

async function createAndSignInUser(
  baseUrl: string,
  db: Database,
  options: {
    avatarUrl?: string;
    coserName?: string;
    email: string;
    name: string;
    password: string;
    role?: "user" | "moderator" | "admin";
    slug?: string;
  }
) {
  const signUpRes = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    body: JSON.stringify({
      email: options.email,
      name: options.name,
      password: options.password,
    }),
    headers: {
      "content-type": "application/json",
      origin: baseUrl,
    },
    method: "POST",
  });
  expect(signUpRes.status).toBe(200);
  const signUpBody = (await signUpRes.json()) as {
    user: { email: string; id: string };
  };
  const userId = signUpBody.user.id;

  await db
    .update(user)
    .set({
      emailVerified: true,
      ...(options.role ? { role: options.role } : {}),
    })
    .where(eq(user.id, userId));

  if (options.slug || options.avatarUrl || options.coserName) {
    await db.insert(bentoPage).values({
      avatarUrl: options.avatarUrl ?? null,
      coserName: options.coserName ?? null,
      isPublic: true,
      role: "photographer",
      slug: options.slug ?? null,
      userId,
    });
  }

  const signInRes = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
    body: JSON.stringify({
      email: options.email,
      password: options.password,
    }),
    headers: {
      "content-type": "application/json",
      origin: baseUrl,
    },
    method: "POST",
  });
  expect(signInRes.status).toBe(200);
  const cookie = extractCookieHeader(signInRes);
  expect(cookie.length).toBeGreaterThan(0);

  return { cookie, userId };
}

async function completeAuthorizationCodeFlow({
  baseUrl,
  clientId,
  clientSecret,
  cookie,
  redirectUri,
  scope = "openid profile email offline_access",
}: {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  cookie: string;
  redirectUri: string;
  scope?: string;
}) {
  const { challenge, verifier } = createPkcePair();
  const state = randomBytes(16).toString("hex");
  const nonce = randomBytes(16).toString("hex");

  const authorizeUrl = new URL(`${baseUrl}/api/auth/oauth2/authorize`);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", clientId);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("scope", scope);
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("nonce", nonce);
  authorizeUrl.searchParams.set("code_challenge", challenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");

  const authRes = await fetch(authorizeUrl, {
    headers: { cookie },
    redirect: "manual",
  });
  expect(authRes.status).toBe(302);
  const location = authRes.headers.get("location");
  expect(location).toBeTruthy();

  let redirectWithCode: URL;
  let signedConsentQuery: string | null = null;
  let sessionCookie = mergeCookies(cookie, authRes);

  const nextUrl = new URL(location as string, baseUrl);
  if (nextUrl.pathname === "/oauth/consent") {
    signedConsentQuery = nextUrl.search.slice(1);
    const consentRes = await fetch(`${baseUrl}/api/auth/oauth2/consent`, {
      body: JSON.stringify({
        accept: true,
        oauth_query: signedConsentQuery,
      }),
      headers: {
        "content-type": "application/json",
        cookie: sessionCookie,
        origin: baseUrl,
      },
      method: "POST",
    });
    expect(consentRes.status).toBe(200);
    sessionCookie = mergeCookies(sessionCookie, consentRes);
    const consentBody = (await consentRes.json()) as {
      redirect?: boolean;
      uri?: string;
      url?: string;
    };
    const finalLocation = consentBody.uri ?? consentBody.url;
    expect(finalLocation).toBeTruthy();
    redirectWithCode = new URL(finalLocation as string);
  } else {
    redirectWithCode = nextUrl;
  }

  expect(redirectWithCode.origin + redirectWithCode.pathname).toBe(redirectUri);
  expect(redirectWithCode.searchParams.get("state")).toBe(state);
  const code = redirectWithCode.searchParams.get("code");
  expect(code).toBeTruthy();

  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString(
    "base64"
  );
  const tokenRes = await fetch(`${baseUrl}/api/auth/oauth2/token`, {
    body: new URLSearchParams({
      code: code as string,
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    }).toString(),
    headers: {
      authorization: `Basic ${basicAuth}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    method: "POST",
  });
  expect(tokenRes.status).toBe(200);
  const tokens = (await tokenRes.json()) as {
    access_token: string;
    id_token: string;
    refresh_token?: string;
    token_type: string;
  };
  expect(tokens.access_token).toBeTruthy();
  expect(tokens.id_token).toBeTruthy();

  return { nonce, signedConsentQuery, tokens };
}

describe("accounts-kira OAuth 2.1 / OIDC server", () => {
  let db: Database;
  let primaryServer: RunningServer;
  let folioServer: RunningServer;
  let adminCookie: string;
  let adminUserId: string;
  let regularUserCookie: string;
  let regularUserId: string;
  let secondUserCookie: string;
  let secondUserId: string;
  let moderatorCookie: string;
  let sharedClientId: string;
  let sharedClientSecret: string;
  const redirectUri = "http://127.0.0.1:49999/api/auth/oauth2/callback/kira";

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    db = createDb({ DATABASE_URL });

    // Clean up any leftover rows from prior test runs so the suite is idempotent.
    await db
      .delete(oauthClient)
      .where(
        inArray(oauthClient.name, [
          "Kira Forms Test",
          "Temp Client",
          "Temp Client Renamed",
        ])
      );
    await db
      .delete(user)
      .where(
        inArray(user.email, [
          ADMIN_EMAIL,
          "hana@kira.test",
          "ren@kira.test",
          "mod@kira.test",
        ])
      );

    const primaryPort = await getFreePort();
    const folioPort = await getFreePort();

    const primaryOrigin = `http://127.0.0.1:${primaryPort}`;
    const folioOrigin = `http://127.0.0.1:${folioPort}`;

    const primary = createServerApp(
      {
        ADMIN_EMAILS: ADMIN_EMAIL,
        BETTER_AUTH_SECRET: SHARED_SECRET,
        BETTER_AUTH_URL: `${primaryOrigin}/api/auth`,
        CORS_ORIGIN: primaryOrigin,
        DATABASE_URL,
        PROFILE_ORIGIN,
      },
      { db, enableEvlog: false }
    );

    const folio = createServerApp(
      {
        ADMIN_EMAILS: ADMIN_EMAIL,
        BETTER_AUTH_SECRET: SHARED_SECRET,
        BETTER_AUTH_URL: `${folioOrigin}/api/auth`,
        CORS_ORIGIN: folioOrigin,
        DATABASE_URL,
        PROFILE_ORIGIN,
      },
      { db, enableEvlog: false }
    );

    primaryServer = await startApp(primary.app, primaryPort);
    folioServer = await startApp(folio.app, folioPort);

    const adminAuth = await createAndSignInUser(primaryServer.baseUrl, db, {
      email: ADMIN_EMAIL,
      name: "Kira Admin",
      password: "AdminPassword123!",
      role: "admin",
    });
    adminCookie = adminAuth.cookie;
    adminUserId = adminAuth.userId;

    const regularAuth = await createAndSignInUser(primaryServer.baseUrl, db, {
      avatarUrl: "/api/media/file/hana-avatar.png",
      coserName: "Hana Cosplay",
      email: "hana@kira.test",
      name: "Hana",
      password: "UserPassword123!",
      slug: "hana-cos",
    });
    regularUserCookie = regularAuth.cookie;
    regularUserId = regularAuth.userId;

    const secondAuth = await createAndSignInUser(primaryServer.baseUrl, db, {
      email: "ren@kira.test",
      name: "Ren",
      password: "UserPassword123!",
      slug: "ren-cos",
    });
    secondUserCookie = secondAuth.cookie;
    secondUserId = secondAuth.userId;

    const modAuth = await createAndSignInUser(primaryServer.baseUrl, db, {
      email: "mod@kira.test",
      name: "Kira Mod",
      password: "ModPassword123!",
      role: "moderator",
    });
    moderatorCookie = modAuth.cookie;
  });

  afterAll(async () => {
    await primaryServer.close();
    await folioServer.close();
    await db.$client.end();
  });

  it("serves GET / and GET /healthz when the database answers, and 503 when it does not", async () => {
    const rootRes = await fetch(`${primaryServer.baseUrl}/`);
    expect(rootRes.status).toBe(200);
    expect(await rootRes.text()).toBe("OK");

    const healthRes = await fetch(`${primaryServer.baseUrl}/healthz`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("cache-control")).toBe("no-store");
    expect(await healthRes.json()).toEqual({ ok: true });

    // Point a separate instance at an unreachable local port with a short timeout
    const brokenPort = await getFreePort();
    const badDb = createDb({
      DATABASE_URL: "postgresql://postgres@127.0.0.1:1/nonexistent",
    });
    const broken = createServerApp(
      {
        BETTER_AUTH_SECRET: SHARED_SECRET,
        BETTER_AUTH_URL: `http://127.0.0.1:${brokenPort}/api/auth`,
        CORS_ORIGIN: `http://127.0.0.1:${brokenPort}`,
        DATABASE_URL: "postgresql://postgres@127.0.0.1:1/nonexistent",
        PROFILE_ORIGIN,
      },
      { db: badDb, enableEvlog: false, healthCheckTimeoutMs: 250 }
    );
    const brokenRunning = await startApp(broken.app, brokenPort);
    try {
      const failRes = await fetch(`${brokenRunning.baseUrl}/healthz`);
      expect(failRes.status).toBe(503);
      const body = (await failRes.json()) as { ok: boolean };
      expect(body.ok).toBe(false);
    } finally {
      await brokenRunning.close();
      await badDb.$client.end();
    }
  });

  it("advertises the accounts issuer and endpoints on all three discovery routes", async () => {
    const paths = [
      "/.well-known/oauth-authorization-server",
      "/.well-known/oauth-authorization-server/api/auth",
      "/.well-known/openid-configuration",
    ];

    const docs = await Promise.all(
      paths.map(async (path) => {
        const res = await fetch(`${primaryServer.baseUrl}${path}`);
        expect(res.status).toBe(200);
        expect(res.headers.get("access-control-allow-origin")).toBe("*");
        return (await res.json()) as Record<string, unknown>;
      })
    );

    for (const doc of docs) {
      expect(doc.issuer).toBe(primaryServer.issuer);
      expect(doc.authorization_endpoint).toBe(
        `${primaryServer.issuer}/oauth2/authorize`
      );
      expect(doc.token_endpoint).toBe(`${primaryServer.issuer}/oauth2/token`);
      expect(doc.jwks_uri).toBe(`${primaryServer.issuer}/jwks`);
    }

    const oidcRes = await fetch(
      `${primaryServer.baseUrl}/.well-known/openid-configuration`
    );
    const oidcDoc = (await oidcRes.json()) as {
      claims_supported: string[];
      userinfo_endpoint: string;
    };
    expect(oidcDoc.userinfo_endpoint).toBe(
      `${primaryServer.issuer}/oauth2/userinfo`
    );
    expect(oidcDoc.claims_supported).toContain("https://kira.pics/profile");
    expect(oidcDoc.claims_supported).toContain("https://kira.pics/role");
  });

  it("rejects admin routes for signed-out callers, non-oauth.manage users, and foreign origins, and audits admin actions", async () => {
    // Signed out -> 401
    const unauthGet = await fetch(
      `${primaryServer.baseUrl}/api/admin/oauth-clients`
    );
    expect(unauthGet.status).toBe(401);

    // Regular user -> 403
    const userGet = await fetch(
      `${primaryServer.baseUrl}/api/admin/oauth-clients`,
      { headers: { cookie: regularUserCookie } }
    );
    expect(userGet.status).toBe(403);

    // Moderator (lacks oauth.manage) -> 403
    const modGet = await fetch(
      `${primaryServer.baseUrl}/api/admin/oauth-clients`,
      { headers: { cookie: moderatorCookie } }
    );
    expect(modGet.status).toBe(403);

    // Admin with foreign origin -> 403
    const foreignPost = await fetch(
      `${primaryServer.baseUrl}/api/admin/oauth-clients`,
      {
        body: JSON.stringify({
          client_name: "Evil App",
          redirect_uris: [redirectUri],
        }),
        headers: {
          "content-type": "application/json",
          cookie: adminCookie,
          origin: "https://evil.example",
        },
        method: "POST",
      }
    );
    expect(foreignPost.status).toBe(403);

    // Admin with missing origin -> 403
    const missingOriginPost = await fetch(
      `${primaryServer.baseUrl}/api/admin/oauth-clients`,
      {
        body: JSON.stringify({
          client_name: "No Origin App",
          redirect_uris: [redirectUri],
        }),
        headers: {
          "content-type": "application/json",
          cookie: adminCookie,
        },
        method: "POST",
      }
    );
    expect(missingOriginPost.status).toBe(403);

    // Admin with trusted origin creates the shared client
    const createRes = await fetch(
      `${primaryServer.baseUrl}/api/admin/oauth-clients`,
      {
        body: JSON.stringify({
          client_name: "Kira Forms Test",
          client_uri: "https://forms.kira.pics",
          redirect_uris: [redirectUri],
          scope: "openid profile email offline_access",
          token_endpoint_auth_method: "client_secret_basic",
        }),
        headers: {
          "content-type": "application/json",
          cookie: adminCookie,
          origin: primaryServer.baseUrl,
        },
        method: "POST",
      }
    );
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as {
      client: { client_id: string; client_secret: string };
    };
    sharedClientId = created.client.client_id;
    sharedClientSecret = created.client.client_secret;
    expect(sharedClientId).toBeTruthy();
    expect(sharedClientSecret).toBeTruthy();

    // Update, rotate-secret, and delete on a temporary client to verify all admin routes + audit log
    const tempCreateRes = await fetch(
      `${primaryServer.baseUrl}/api/admin/oauth-clients`,
      {
        body: JSON.stringify({
          client_name: "Temp Client",
          redirect_uris: [redirectUri],
        }),
        headers: {
          "content-type": "application/json",
          cookie: adminCookie,
          origin: primaryServer.baseUrl,
        },
        method: "POST",
      }
    );
    expect(tempCreateRes.status).toBe(200);
    const tempClient = (
      (await tempCreateRes.json()) as { client: { client_id: string } }
    ).client;

    const patchRes = await fetch(
      `${primaryServer.baseUrl}/api/admin/oauth-clients/${tempClient.client_id}`,
      {
        body: JSON.stringify({ client_name: "Temp Client Renamed" }),
        headers: {
          "content-type": "application/json",
          cookie: adminCookie,
          origin: primaryServer.baseUrl,
        },
        method: "PATCH",
      }
    );
    expect(patchRes.status).toBe(200);

    const rotateRes = await fetch(
      `${primaryServer.baseUrl}/api/admin/oauth-clients/${tempClient.client_id}/rotate-secret`,
      {
        headers: {
          cookie: adminCookie,
          origin: primaryServer.baseUrl,
        },
        method: "POST",
      }
    );
    expect(rotateRes.status).toBe(200);

    const deleteRes = await fetch(
      `${primaryServer.baseUrl}/api/admin/oauth-clients/${tempClient.client_id}`,
      {
        headers: {
          cookie: adminCookie,
          origin: primaryServer.baseUrl,
        },
        method: "DELETE",
      }
    );
    expect(deleteRes.status).toBe(200);

    const auditRows = await db
      .select({ action: staffAuditLog.action })
      .from(staffAuditLog)
      .where(eq(staffAuditLog.actorUserId, adminUserId));
    const actions = new Set(auditRows.map((row) => row.action));
    expect(actions.has("oauth.create")).toBe(true);
    expect(actions.has("oauth.update")).toBe(true);
    expect(actions.has("oauth.rotate_secret")).toBe(true);
    expect(actions.has("oauth.delete")).toBe(true);
  });

  it("completes a full authorization-code + PKCE flow, verifies ID token via JWKS, and resolves profile claims against PROFILE_ORIGIN", async () => {
    const { nonce, signedConsentQuery, tokens } =
      await completeAuthorizationCodeFlow({
        baseUrl: primaryServer.baseUrl,
        clientId: sharedClientId,
        clientSecret: sharedClientSecret,
        cookie: regularUserCookie,
        redirectUri,
      });

    // Verify valid signed consent query works on /api/oauth/consent-context
    expect(signedConsentQuery).toBeTruthy();
    const consentCtxRes = await fetch(
      `${primaryServer.baseUrl}/api/oauth/consent-context?${signedConsentQuery}`,
      { headers: { cookie: regularUserCookie } }
    );
    expect(consentCtxRes.status).toBe(200);
    const consentCtx = (await consentCtxRes.json()) as {
      client: { client_name: string };
      clientId: string;
      scope: string;
    };
    expect(consentCtx.clientId).toBe(sharedClientId);
    expect(consentCtx.client.client_name).toBe("Kira Forms Test");

    // Verify ID token against JWKS
    const jwksRes = await fetch(`${primaryServer.issuer}/jwks`);
    expect(jwksRes.status).toBe(200);
    const jwkSet = (await jwksRes.json()) as JSONWebKeySet;
    const jwks = createLocalJWKSet(jwkSet);

    const verified = await jwtVerify(tokens.id_token, jwks, {
      audience: sharedClientId,
      issuer: primaryServer.issuer,
    });
    expect(verified.payload.sub).toBe(regularUserId);
    expect(verified.payload.nonce).toBe(nonce);
    expect(verified.payload.name).toBe("Hana Cosplay");
    expect(verified.payload.preferred_username).toBe("hana-cos");
    expect(verified.payload.picture).toBe(
      `${PROFILE_ORIGIN}/api/media/file/hana-avatar.png`
    );
    expect(verified.payload["https://kira.pics/profile"]).toBe(
      `${PROFILE_ORIGIN}/p/hana-cos`
    );
    expect(verified.payload["https://kira.pics/role"]).toBe("photographer");
    expect(String(verified.payload.picture)).not.toContain(
      primaryServer.baseUrl
    );
    expect(String(verified.payload["https://kira.pics/profile"])).not.toContain(
      primaryServer.baseUrl
    );

    // Verify UserInfo endpoint returns the same PROFILE_ORIGIN-resolved claims
    const userInfoRes = await fetch(`${primaryServer.issuer}/oauth2/userinfo`, {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    expect(userInfoRes.status).toBe(200);
    const userInfo = (await userInfoRes.json()) as Record<string, unknown>;
    expect(userInfo.sub).toBe(regularUserId);
    expect(userInfo.email).toBe("hana@kira.test");
    expect(userInfo.picture).toBe(
      `${PROFILE_ORIGIN}/api/media/file/hana-avatar.png`
    );
    expect(userInfo["https://kira.pics/profile"]).toBe(
      `${PROFILE_ORIGIN}/p/hana-cos`
    );
    expect(userInfo["https://kira.pics/role"]).toBe("photographer");

    // Verify unsigned and tampered consent queries get 400
    const unsignedRes = await fetch(
      `${primaryServer.baseUrl}/api/oauth/consent-context?client_id=${sharedClientId}&scope=openid`,
      { headers: { cookie: regularUserCookie } }
    );
    expect(unsignedRes.status).toBe(400);

    const tamperedParams = new URLSearchParams(signedConsentQuery as string);
    tamperedParams.set("scope", "openid profile email admin");
    const tamperedRes = await fetch(
      `${primaryServer.baseUrl}/api/oauth/consent-context?${tamperedParams.toString()}`,
      { headers: { cookie: regularUserCookie } }
    );
    expect(tamperedRes.status).toBe(400);
  });

  it("lists authorized apps, rejects signed-out callers, and revokes only that user's consent and tokens", async () => {
    // Signed-out GET and DELETE -> 401
    const unauthList = await fetch(`${primaryServer.baseUrl}/api/account/apps`);
    expect(unauthList.status).toBe(401);

    const unauthRevoke = await fetch(
      `${primaryServer.baseUrl}/api/account/apps/${sharedClientId}`,
      {
        headers: { origin: primaryServer.baseUrl },
        method: "DELETE",
      }
    );
    expect(unauthRevoke.status).toBe(401);

    // Foreign origin on DELETE -> 403
    const foreignRevoke = await fetch(
      `${primaryServer.baseUrl}/api/account/apps/${sharedClientId}`,
      {
        headers: {
          cookie: regularUserCookie,
          origin: "https://evil.example",
        },
        method: "DELETE",
      }
    );
    expect(foreignRevoke.status).toBe(403);

    // Second user also authorizes the same client
    const secondFlow = await completeAuthorizationCodeFlow({
      baseUrl: primaryServer.baseUrl,
      clientId: sharedClientId,
      clientSecret: sharedClientSecret,
      cookie: secondUserCookie,
      redirectUri,
    });
    expect(secondFlow.tokens.access_token).toBeTruthy();

    // First user sees the app in /api/account/apps
    const listBefore = await fetch(
      `${primaryServer.baseUrl}/api/account/apps`,
      {
        headers: { cookie: regularUserCookie },
      }
    );
    expect(listBefore.status).toBe(200);
    const listBeforeBody = (await listBefore.json()) as {
      apps: { clientId: string; name: string }[];
      canManageOAuth: boolean;
    };
    expect(listBeforeBody.canManageOAuth).toBe(false);
    expect(listBeforeBody.apps.some((a) => a.clientId === sharedClientId)).toBe(
      true
    );

    // First user revokes the app
    const revokeRes = await fetch(
      `${primaryServer.baseUrl}/api/account/apps/${sharedClientId}`,
      {
        headers: {
          cookie: regularUserCookie,
          origin: primaryServer.baseUrl,
        },
        method: "DELETE",
      }
    );
    expect(revokeRes.status).toBe(200);
    expect(await revokeRes.json()).toEqual({ ok: true });

    // First user's consent, access tokens, and refresh tokens for this client are gone
    const [u1Consents, u1Access, u1Refresh] = await Promise.all([
      db
        .select()
        .from(oauthConsent)
        .where(
          and(
            eq(oauthConsent.userId, regularUserId),
            eq(oauthConsent.clientId, sharedClientId)
          )
        ),
      db
        .select()
        .from(oauthAccessToken)
        .where(
          and(
            eq(oauthAccessToken.userId, regularUserId),
            eq(oauthAccessToken.clientId, sharedClientId)
          )
        ),
      db
        .select()
        .from(oauthRefreshToken)
        .where(
          and(
            eq(oauthRefreshToken.userId, regularUserId),
            eq(oauthRefreshToken.clientId, sharedClientId)
          )
        ),
    ]);
    expect(u1Consents.length).toBe(0);
    expect(u1Access.length).toBe(0);
    expect(u1Refresh.length).toBe(0);

    // Second user's consent, access token, and refresh token remain intact
    const [u2Consents, u2Access, u2Refresh] = await Promise.all([
      db
        .select()
        .from(oauthConsent)
        .where(
          and(
            eq(oauthConsent.userId, secondUserId),
            eq(oauthConsent.clientId, sharedClientId)
          )
        ),
      db
        .select()
        .from(oauthAccessToken)
        .where(
          and(
            eq(oauthAccessToken.userId, secondUserId),
            eq(oauthAccessToken.clientId, sharedClientId)
          )
        ),
      db
        .select()
        .from(oauthRefreshToken)
        .where(
          and(
            eq(oauthRefreshToken.userId, secondUserId),
            eq(oauthRefreshToken.clientId, sharedClientId)
          )
        ),
    ]);
    expect(u2Consents.length).toBe(1);
    expect(u2Access.length).toBeGreaterThanOrEqual(1);
    expect(u2Refresh.length).toBeGreaterThanOrEqual(1);

    // Second user's access token still works against UserInfo
    const u2InfoRes = await fetch(`${primaryServer.issuer}/oauth2/userinfo`, {
      headers: { authorization: `Bearer ${secondFlow.tokens.access_token}` },
    });
    expect(u2InfoRes.status).toBe(200);
  });

  it("allows a client created on the accounts server to complete sign-in on a second (folio) server sharing the database and secret", async () => {
    // Sign the same user in on the second (folio) server (host-only cookies are separate per host)
    const folioSignIn = await fetch(
      `${folioServer.baseUrl}/api/auth/sign-in/email`,
      {
        body: JSON.stringify({
          email: "hana@kira.test",
          password: "UserPassword123!",
        }),
        headers: {
          "content-type": "application/json",
          origin: folioServer.baseUrl,
        },
        method: "POST",
      }
    );
    expect(folioSignIn.status).toBe(200);
    const folioCookie = extractCookieHeader(folioSignIn);

    // Complete full authorization-code + PKCE flow on the folio server using the client created on primaryServer
    const { nonce, tokens } = await completeAuthorizationCodeFlow({
      baseUrl: folioServer.baseUrl,
      clientId: sharedClientId,
      clientSecret: sharedClientSecret,
      cookie: folioCookie,
      redirectUri,
    });

    // Verify folio discovery advertises folio issuer
    const folioDiscoveryRes = await fetch(
      `${folioServer.baseUrl}/.well-known/openid-configuration`
    );
    expect(folioDiscoveryRes.status).toBe(200);
    const folioDiscovery = (await folioDiscoveryRes.json()) as {
      issuer: string;
      jwks_uri: string;
      userinfo_endpoint: string;
    };
    expect(folioDiscovery.issuer).toBe(folioServer.issuer);

    // Verify ID token issued by folio against folio's JWKS (decrypted with the shared secret)
    const folioJwksRes = await fetch(folioDiscovery.jwks_uri);
    expect(folioJwksRes.status).toBe(200);
    const folioJwks = createLocalJWKSet(
      (await folioJwksRes.json()) as JSONWebKeySet
    );

    const verified = await jwtVerify(tokens.id_token, folioJwks, {
      audience: sharedClientId,
      issuer: folioServer.issuer,
    });
    expect(verified.payload.sub).toBe(regularUserId);
    expect(verified.payload.nonce).toBe(nonce);
    expect(verified.payload.iss).toBe(folioServer.issuer);
    expect(verified.payload.iss).not.toBe(primaryServer.issuer);

    // Verify UserInfo on folio
    const folioUserInfoRes = await fetch(folioDiscovery.userinfo_endpoint, {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    expect(folioUserInfoRes.status).toBe(200);
    const folioUserInfo = (await folioUserInfoRes.json()) as {
      email: string;
      sub: string;
    };
    expect(folioUserInfo.sub).toBe(regularUserId);
    expect(folioUserInfo.email).toBe("hana@kira.test");
  });
});
