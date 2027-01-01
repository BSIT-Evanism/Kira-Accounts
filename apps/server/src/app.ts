import { type AuthConfig, createAuth } from "@accounts-kira/auth";
import { isTrustedOrigin } from "@accounts-kira/auth/origins";
import {
  createDb,
  type Database,
  type DatabaseConfig,
} from "@accounts-kira/db";
import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import { cors } from "@elysiajs/cors";
import { node } from "@elysiajs/node";
import { sql } from "drizzle-orm";
import { Elysia } from "elysia";
import {
  type BetterAuthInstance,
  createAuthMiddleware,
} from "evlog/better-auth";
import { evlog } from "evlog/elysia";
import { createFsDrain } from "evlog/fs";
import { createAccountAppsApi } from "./account-apps";
import { createOAuthAdminApi } from "./oauth-admin";
import { createSessionReader } from "./request-session";
import { keepEveryCookie } from "./response-cookies";
import { createStaffAccess } from "./staff-access";

export type ServerConfig = AuthConfig & DatabaseConfig;

const DEFAULT_HEALTH_TIMEOUT_MS = 1500;

async function checkDatabaseHealth(
  database: Database,
  timeoutMs: number
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      database.execute(sql`select 1`),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error("Database health check timed out"));
        }, timeoutMs);
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export function createServerApp(
  config: ServerConfig,
  options?: {
    db?: Database;
    enableEvlog?: boolean;
    healthCheckTimeoutMs?: number;
  }
) {
  const db = options?.db ?? createDb(config);
  const auth = createAuth(config, db);
  const sessions = createSessionReader((headers) =>
    auth.api.getSession({ headers })
  );
  const staffAccess = createStaffAccess({
    adminEmails: config.ADMIN_EMAILS,
    db,
    sessions,
  });

  const allowedOrigins = [
    new URL(config.CORS_ORIGIN).origin,
    new URL(config.BETTER_AUTH_URL).origin,
  ];
  const hasAllowedOrigin = (request: Request): boolean =>
    isTrustedOrigin(request.headers.get("origin"), allowedOrigins);

  const oauthMetadataHeaders = {
    headers: { "Access-Control-Allow-Origin": "*" },
  };
  const handleAuthServerMetadata = oauthProviderAuthServerMetadata(
    auth,
    oauthMetadataHeaders
  );
  const handleOpenIdMetadata = oauthProviderOpenIdConfigMetadata(
    auth,
    oauthMetadataHeaders
  );

  const healthCheckTimeoutMs =
    options?.healthCheckTimeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS;
  const enableEvlog = options?.enableEvlog ?? process.env.NODE_ENV !== "test";

  const routes = new Elysia()
    .use(
      cors({
        allowedHeaders: [
          "Content-Type",
          "Authorization",
          "x-kira-form-ts",
          "x-kira-hp",
        ],
        credentials: true,
        methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        origin: (request) =>
          isTrustedOrigin(request.headers.get("origin"), allowedOrigins),
      })
    )
    .get("/", () => "OK")
    .get("/healthz", async ({ set, status }) => {
      set.headers["cache-control"] = "no-store";
      const healthy = await checkDatabaseHealth(db, healthCheckTimeoutMs);
      if (!healthy) {
        return status(503, { error: "Database unavailable", ok: false });
      }
      return { ok: true };
    })
    .all("/api/auth/*", async (context) => {
      const { request, set, status } = context;
      if (["POST", "GET"].includes(request.method)) {
        const response = await auth.handler(request);
        return keepEveryCookie(response, set);
      }
      return status(405);
    })
    .get("/.well-known/oauth-authorization-server", ({ request }) =>
      handleAuthServerMetadata(request)
    )
    .get("/.well-known/oauth-authorization-server/api/auth", ({ request }) =>
      handleAuthServerMetadata(request)
    )
    .get("/.well-known/openid-configuration", ({ request }) =>
      handleOpenIdMetadata(request)
    )
    .use(
      createAccountAppsApi({
        db,
        hasAllowedOrigin,
        sessions,
        staffAccess,
      })
    )
    .use(
      createOAuthAdminApi({
        auth,
        hasAllowedOrigin,
        staffAccess,
      })
    );

  const app = enableEvlog
    ? new Elysia({ adapter: node() })
        .use(
          evlog({
            drain:
              process.env.NODE_ENV === "production"
                ? undefined
                : createFsDrain(),
          })
        )
        .derive(async ({ request, log }) => {
          if (
            request.method === "OPTIONS" ||
            !(
              request.headers.has("cookie") ||
              request.headers.has("authorization")
            )
          ) {
            return {};
          }
          const identifyUser = createAuthMiddleware(
            {
              api: { getSession: () => sessions.prime(request) },
            } satisfies BetterAuthInstance,
            { exclude: ["/api/auth/**"], maskEmail: true }
          );
          await identifyUser(
            log,
            request.headers,
            new URL(request.url).pathname
          );
          return {};
        })
        .use(routes)
    : new Elysia({ adapter: node() }).use(routes);

  return { app, auth, db, sessions, staffAccess };
}
