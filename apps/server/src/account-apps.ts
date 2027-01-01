import type { Auth } from "@accounts-kira/auth";
import type { Database } from "@accounts-kira/db";
import {
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
} from "@accounts-kira/db/schema/auth";
import { and, desc, eq } from "drizzle-orm";
import { Elysia } from "elysia";
import type { SessionReader } from "./request-session";
import type { StaffAccess } from "./staff-access";

type AuthSession = Awaited<ReturnType<Auth["api"]["getSession"]>>;

export function createAccountAppsApi({
  db,
  hasAllowedOrigin,
  sessions,
  staffAccess,
}: {
  db: Database;
  hasAllowedOrigin: (request: Request) => boolean;
  sessions: SessionReader<AuthSession>;
  staffAccess: StaffAccess;
}) {
  return new Elysia()
    .get("/api/account/apps", async ({ request, status }) => {
      const session = await sessions.get(request);
      if (!session?.user) {
        return status(401, { error: "Unauthorized" });
      }

      const [rows, canManageOAuth] = await Promise.all([
        db
          .select({
            clientId: oauthConsent.clientId,
            createdAt: oauthConsent.createdAt,
            icon: oauthClient.icon,
            name: oauthClient.name,
            scopes: oauthConsent.scopes,
            updatedAt: oauthConsent.updatedAt,
            uri: oauthClient.uri,
          })
          .from(oauthConsent)
          .innerJoin(
            oauthClient,
            eq(oauthConsent.clientId, oauthClient.clientId)
          )
          .where(eq(oauthConsent.userId, session.user.id))
          .orderBy(desc(oauthConsent.updatedAt), desc(oauthConsent.createdAt)),
        staffAccess.can(session.user, "oauth.manage"),
      ]);

      return {
        apps: rows.map((row) => ({
          clientId: row.clientId,
          createdAt: row.createdAt,
          icon: row.icon,
          name: row.name ?? row.clientId,
          scopes: row.scopes,
          updatedAt: row.updatedAt,
          uri: row.uri,
        })),
        canManageOAuth,
      };
    })
    .delete(
      "/api/account/apps/:clientId",
      async ({ params, request, status }) => {
        if (!hasAllowedOrigin(request)) {
          return status(403, { error: "Forbidden origin" });
        }

        const session = await sessions.get(request);
        if (!session?.user) {
          return status(401, { error: "Unauthorized" });
        }

        const userId = session.user.id;
        const { clientId } = params;

        await db.transaction(async (tx) => {
          await tx
            .delete(oauthAccessToken)
            .where(
              and(
                eq(oauthAccessToken.userId, userId),
                eq(oauthAccessToken.clientId, clientId)
              )
            );
          await tx
            .delete(oauthRefreshToken)
            .where(
              and(
                eq(oauthRefreshToken.userId, userId),
                eq(oauthRefreshToken.clientId, clientId)
              )
            );
          await tx
            .delete(oauthConsent)
            .where(
              and(
                eq(oauthConsent.userId, userId),
                eq(oauthConsent.clientId, clientId)
              )
            );
        });

        return { ok: true };
      }
    );
}
