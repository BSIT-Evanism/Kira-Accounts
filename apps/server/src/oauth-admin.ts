import type { Auth } from "@accounts-kira/auth";
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { APIError } from "better-auth/api";
import { Elysia } from "elysia";
import { z } from "zod";
import type { StaffAccess } from "./staff-access";

const redirectUriArraySchema = z.array(z.string().trim().min(1)).min(1);

const createOAuthClientSchema = z
  .object({
    client_name: z.string().trim().min(1).max(120),
    client_uri: z.string().trim().url().optional(),
    enable_end_session: z.boolean().optional(),
    post_logout_redirect_uris: z.array(z.string().trim().min(1)).optional(),
    redirect_uris: redirectUriArraySchema,
    scope: z.string().trim().max(500).optional(),
    skip_consent: z.boolean().optional(),
    token_endpoint_auth_method: z
      .enum(["client_secret_basic", "client_secret_post", "none"])
      .optional(),
  })
  .strict();

const updateOAuthClientSchema = z
  .object({
    client_name: z.string().trim().min(1).max(120).optional(),
    client_uri: z.string().trim().url().optional(),
    disabled: z.boolean().optional(),
    enable_end_session: z.boolean().optional(),
    post_logout_redirect_uris: z.array(z.string().trim().min(1)).optional(),
    redirect_uris: redirectUriArraySchema.optional(),
    scope: z.string().trim().max(500).optional(),
    skip_consent: z.boolean().optional(),
  })
  .strict();

function getErrorStatus(err: unknown): number {
  if (err instanceof APIError) {
    return typeof err.statusCode === "number" ? err.statusCode : 400;
  }
  return 500;
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof APIError || err instanceof Error) {
    return err.message || fallback;
  }
  return fallback;
}

function extractSignedOAuthParams(requestUrl: string): URLSearchParams | null {
  const params = new URL(requestUrl).searchParams;
  const signedKeys = new Set(["sig", "ba_param", ...params.getAll("ba_param")]);
  const filtered = new URLSearchParams();
  for (const [key, value] of params.entries()) {
    if (signedKeys.has(key)) {
      filtered.append(key, value);
    }
  }
  if (!filtered.get("sig")) {
    return null;
  }
  return filtered;
}

function parseClaimsList(rawClaims: string | null): string[] {
  if (!rawClaims) {
    return [];
  }
  try {
    const parsed = JSON.parse(rawClaims) as {
      userinfo?: Record<string, unknown>;
    } | null;
    if (parsed?.userinfo && typeof parsed.userinfo === "object") {
      return Object.keys(parsed.userinfo);
    }
    return [];
  } catch {
    return [];
  }
}

export function createOAuthAdminApi({
  auth,
  hasAllowedOrigin,
  staffAccess,
}: {
  auth: Auth;
  hasAllowedOrigin: (request: Request) => boolean;
  staffAccess: StaffAccess;
}) {
  return new Elysia()
    .get("/api/oauth/consent-context", async ({ request, status }) => {
      const signedParams = extractSignedOAuthParams(request.url);
      if (!signedParams) {
        return status(400, {
          error: "Invalid or expired authorization request.",
        });
      }

      const { secret } = await auth.$context;
      const isValid = await verifyOAuthQueryParams(
        signedParams.toString(),
        secret
      );
      if (!isValid) {
        return status(400, {
          error: "Invalid or expired authorization request.",
        });
      }

      const clientId = signedParams.get("client_id");
      const redirectUri = signedParams.get("redirect_uri") ?? "";
      if (!clientId) {
        return status(400, { error: "Missing client_id in request." });
      }

      try {
        const client = await auth.api.getOAuthClientPublic({
          headers: request.headers,
          query: { client_id: clientId },
        });
        return {
          claims: parseClaimsList(signedParams.get("claims")),
          client,
          clientId,
          redirectUri,
          scope: signedParams.get("scope") ?? "openid",
        };
      } catch (err) {
        const code = getErrorStatus(err);
        if (code === 401) {
          return status(401, { error: "Unauthorized" });
        }
        if (code === 404) {
          return status(404, {
            error: "OAuth application not found or disabled.",
          });
        }
        return status(code === 400 ? 400 : 500, {
          error: getErrorMessage(err, "Could not load OAuth application."),
        });
      }
    })
    .get("/api/admin/oauth-clients", async ({ request, status }) => {
      const adminCheck = await staffAccess.requirePermission(
        request,
        "oauth.manage"
      );
      if ("error" in adminCheck) {
        return status(adminCheck.status, { error: adminCheck.error });
      }

      try {
        const clients = await auth.api.getOAuthClients({
          headers: request.headers,
        });
        return { clients };
      } catch (err) {
        return status(getErrorStatus(err) === 401 ? 401 : 500, {
          error: getErrorMessage(err, "Failed to load OAuth clients."),
        });
      }
    })
    .post("/api/admin/oauth-clients", async ({ body, request, status }) => {
      if (!hasAllowedOrigin(request)) {
        return status(403, { error: "Forbidden origin" });
      }
      const adminCheck = await staffAccess.requirePermission(
        request,
        "oauth.manage"
      );
      if ("error" in adminCheck) {
        return status(adminCheck.status, { error: adminCheck.error });
      }

      const parsed = createOAuthClientSchema.safeParse(body);
      if (!parsed.success) {
        return status(400, {
          error:
            parsed.error.issues[0]?.message ?? "Invalid OAuth client payload.",
        });
      }

      try {
        const client = await auth.api.adminCreateOAuthClient({
          body: {
            application_type: "web",
            client_name: parsed.data.client_name,
            client_uri: parsed.data.client_uri,
            enable_end_session: parsed.data.enable_end_session,
            post_logout_redirect_uris: parsed.data.post_logout_redirect_uris,
            redirect_uris: parsed.data.redirect_uris,
            scope: parsed.data.scope,
            skip_consent: parsed.data.skip_consent,
            token_endpoint_auth_method:
              parsed.data.token_endpoint_auth_method ?? "client_secret_basic",
          },
          headers: request.headers,
        });
        await staffAccess.audit({
          action: "oauth.create",
          actorUserId: adminCheck.user.id,
          meta: { name: parsed.data.client_name },
        });
        return { client };
      } catch (err) {
        const code = getErrorStatus(err);
        return status(code >= 400 && code < 500 ? code : 500, {
          error: getErrorMessage(err, "Could not create OAuth client."),
        });
      }
    })
    .patch(
      "/api/admin/oauth-clients/:clientId",
      async ({ body, params, request, status }) => {
        if (!hasAllowedOrigin(request)) {
          return status(403, { error: "Forbidden origin" });
        }
        const adminCheck = await staffAccess.requirePermission(
          request,
          "oauth.manage"
        );
        if ("error" in adminCheck) {
          return status(adminCheck.status, { error: adminCheck.error });
        }

        const parsed = updateOAuthClientSchema.safeParse(body);
        if (!parsed.success) {
          return status(400, {
            error:
              parsed.error.issues[0]?.message ??
              "Invalid OAuth update payload.",
          });
        }

        try {
          const client = await auth.api.adminUpdateOAuthClient({
            body: {
              client_id: params.clientId,
              update: parsed.data,
            },
            headers: request.headers,
          });
          await staffAccess.audit({
            action: "oauth.update",
            actorUserId: adminCheck.user.id,
            meta: { clientId: params.clientId },
          });
          return { client };
        } catch (err) {
          const code = getErrorStatus(err);
          return status(code >= 400 && code < 500 ? code : 500, {
            error: getErrorMessage(err, "Could not update OAuth client."),
          });
        }
      }
    )
    .post(
      "/api/admin/oauth-clients/:clientId/rotate-secret",
      async ({ params, request, status }) => {
        if (!hasAllowedOrigin(request)) {
          return status(403, { error: "Forbidden origin" });
        }
        const adminCheck = await staffAccess.requirePermission(
          request,
          "oauth.manage"
        );
        if ("error" in adminCheck) {
          return status(adminCheck.status, { error: adminCheck.error });
        }

        try {
          const result = await auth.api.rotateClientSecret({
            body: { client_id: params.clientId },
            headers: request.headers,
          });
          await staffAccess.audit({
            action: "oauth.rotate_secret",
            actorUserId: adminCheck.user.id,
            meta: { clientId: params.clientId },
          });
          return result;
        } catch (err) {
          const code = getErrorStatus(err);
          return status(code >= 400 && code < 500 ? code : 500, {
            error: getErrorMessage(err, "Could not rotate client secret."),
          });
        }
      }
    )
    .delete(
      "/api/admin/oauth-clients/:clientId",
      async ({ params, request, status }) => {
        if (!hasAllowedOrigin(request)) {
          return status(403, { error: "Forbidden origin" });
        }
        const adminCheck = await staffAccess.requirePermission(
          request,
          "oauth.manage"
        );
        if ("error" in adminCheck) {
          return status(adminCheck.status, { error: adminCheck.error });
        }

        try {
          await auth.api.deleteOAuthClient({
            body: { client_id: params.clientId },
            headers: request.headers,
          });
          await staffAccess.audit({
            action: "oauth.delete",
            actorUserId: adminCheck.user.id,
            meta: { clientId: params.clientId },
          });
          return { ok: true };
        } catch (err) {
          const code = getErrorStatus(err);
          return status(code >= 400 && code < 500 ? code : 500, {
            error: getErrorMessage(err, "Could not delete OAuth client."),
          });
        }
      }
    );
}
