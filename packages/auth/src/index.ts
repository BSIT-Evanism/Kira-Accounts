import type { Database } from "@accounts-kira/db";
import {
  account,
  jwks,
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource,
  rateLimit,
  session,
  user,
  verification,
} from "@accounts-kira/db/schema/auth";
import { bentoPage } from "@accounts-kira/db/schema/bento";
import { createEmailSender } from "@accounts-kira/email";
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { oauthProvider } from "@better-auth/oauth-provider";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { admin } from "better-auth/plugins/admin";
import { emailOTP } from "better-auth/plugins/email-otp";
import { jwt } from "better-auth/plugins/jwt";
import { and, eq } from "drizzle-orm";

import {
  canonicalizeEmail,
  validateAntiBotSignals,
  validateSignupEmail,
} from "./email-guard";
import { isTrustedOrigin } from "./origins";
import { ac, isAdminRole, KIRA_ROLES } from "./permissions";

export const DEFAULT_PROFILE_ORIGIN = "https://portfolio.kira.pics";

export interface AuthConfig {
  ADMIN_EMAILS?: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  CORS_ORIGIN: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  PROFILE_ORIGIN?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
}

function parseAdminEmails(raw: string | undefined): Set<string> {
  if (!raw) {
    return new Set();
  }
  return new Set(
    raw
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean)
  );
}

function resolveAbsoluteAvatarUrl(
  rawUrl: string | null | undefined,
  profileOrigin: string
): string | undefined {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    return undefined;
  }
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed;
  }
  if (trimmed.startsWith("/")) {
    return `${profileOrigin}${trimmed}`;
  }
  return undefined;
}

const PROFILE_CLAIM_KEYS = [
  "name",
  "preferred_username",
  "picture",
  "https://kira.pics/role",
  "https://kira.pics/profile",
] as const;

function shouldIncludeClaim(
  key: string,
  hasProfile: boolean,
  requested: Set<string>
): boolean {
  return hasProfile || requested.has(key);
}

async function loadKiraProfileClaims(
  database: Database,
  currentUser: {
    id: string;
    image?: string | null;
    name?: string | null;
  },
  hasProfile: boolean,
  requested: Set<string>,
  profileOrigin: string
): Promise<Record<string, unknown>> {
  const [page] = await database
    .select({
      avatarUrl: bentoPage.avatarUrl,
      coserName: bentoPage.coserName,
      role: bentoPage.role,
      slug: bentoPage.slug,
    })
    .from(bentoPage)
    .where(eq(bentoPage.userId, currentUser.id))
    .limit(1);

  const displayName = page?.coserName?.trim() || currentUser.name?.trim();
  const slug = page?.slug?.trim();
  const picture = resolveAbsoluteAvatarUrl(
    page?.avatarUrl ?? currentUser.image,
    profileOrigin
  );
  const profileUrl = slug
    ? `${profileOrigin}/p/${encodeURIComponent(slug)}`
    : undefined;

  const candidateClaims: Record<string, unknown> = {
    "https://kira.pics/profile": profileUrl,
    "https://kira.pics/role": page?.role ?? "coser",
    name: displayName || undefined,
    picture,
    preferred_username: slug || undefined,
  };

  const claims: Record<string, unknown> = {};
  for (const key of PROFILE_CLAIM_KEYS) {
    const value = candidateClaims[key];
    if (value !== undefined && shouldIncludeClaim(key, hasProfile, requested)) {
      claims[key] = value;
    }
  }
  return claims;
}

async function loadKiraOidcClaims(
  database: Database,
  currentUser: {
    email?: string | null;
    emailVerified?: boolean | null;
    id: string;
    image?: string | null;
    name?: string | null;
  },
  scopes: string[],
  profileOrigin: string,
  requestedClaims?: string[],
  includeEmailClaims = false
): Promise<Record<string, unknown>> {
  const requested = new Set(requestedClaims ?? []);
  const hasProfile = scopes.includes("profile");
  const wantsProfileData =
    hasProfile || PROFILE_CLAIM_KEYS.some((key) => requested.has(key));

  const claims = wantsProfileData
    ? await loadKiraProfileClaims(
        database,
        currentUser,
        hasProfile,
        requested,
        profileOrigin
      )
    : {};

  if (includeEmailClaims && scopes.includes("email") && currentUser.email) {
    claims.email = currentUser.email;
    claims.email_verified = Boolean(currentUser.emailVerified);
  }

  return claims;
}

export function createAuth(env: AuthConfig, database: Database) {
  const webOrigin = new URL(env.CORS_ORIGIN).origin;
  const authOrigin = new URL(env.BETTER_AUTH_URL).origin;
  const profileOrigin = new URL(
    env.PROFILE_ORIGIN?.trim() ||
      process.env.PROFILE_ORIGIN?.trim() ||
      DEFAULT_PROFILE_ORIGIN
  ).origin;

  const loginPage = webOrigin === authOrigin ? "/login" : `${webOrigin}/login`;
  const consentPage =
    webOrigin === authOrigin ? "/oauth/consent" : `${webOrigin}/oauth/consent`;
  const adminEmails = parseAdminEmails(
    env.ADMIN_EMAILS ?? process.env.ADMIN_EMAILS
  );
  const googleClientId = env.GOOGLE_CLIENT_ID ?? process.env.GOOGLE_CLIENT_ID;
  const googleClientSecret =
    env.GOOGLE_CLIENT_SECRET ?? process.env.GOOGLE_CLIENT_SECRET;
  const resendApiKey = env.RESEND_API_KEY ?? process.env.RESEND_API_KEY;
  const resendFromEmail =
    env.RESEND_FROM_EMAIL ?? process.env.RESEND_FROM_EMAIL;
  const emailSender = resendApiKey
    ? createEmailSender({ apiKey: resendApiKey, fromEmail: resendFromEmail })
    : null;
  const trustedOriginList = [
    webOrigin,
    ...(authOrigin === webOrigin ? [] : [authOrigin]),
    ...(process.env.NODE_ENV === "development"
      ? ["http://localhost:*", "http://127.0.0.1:*"]
      : []),
  ];

  const isPrivilegedOAuthAdmin = (
    currentUser:
      | {
          email?: string | null;
          emailVerified?: boolean | null;
          role?: string | null;
        }
      | undefined
  ): boolean => {
    if (!currentUser) {
      return false;
    }
    if (isAdminRole(currentUser.role)) {
      return true;
    }
    return Boolean(
      currentUser.emailVerified &&
        currentUser.email &&
        adminEmails.has(currentUser.email.toLowerCase())
    );
  };

  return betterAuth({
    account: {
      accountLinking: {
        allowDifferentEmails: false,
        enabled: true,
        requireLocalEmailVerified: false,
        trustedProviders: ["google"],
        updateUserInfoOnLink: true,
      },
    },
    advanced: {
      // Session cookies remain host-only (no crossSubDomainCookies / .kira.pics domain).
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: env.BETTER_AUTH_URL.startsWith("https://") ? "none" : "lax",
        secure: env.BETTER_AUTH_URL.startsWith("https://"),
      },
      ipAddress: {
        // Behind Cloudflare's tunnel the other two name our own proxies, which
        // would put every visitor in one rate-limit bucket.
        ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for", "x-real-ip"],
      },
    },
    baseURL: env.BETTER_AUTH_URL,
    database: drizzleAdapter(database, {
      provider: "pg",
      schema: {
        account,
        jwks,
        oauthAccessToken,
        oauthClient,
        oauthClientAssertion,
        oauthClientResource,
        oauthConsent,
        oauthRefreshToken,
        oauthResource,
        rateLimit,
        session,
        user,
        verification,
      },
    }),
    databaseHooks: {
      account: {
        create: {
          after: async (newAccount) => {
            if (newAccount.providerId === "google") {
              await database
                .update(user)
                .set({ emailVerified: true })
                .where(eq(user.id, newAccount.userId));
            }
          },
          // Anyone can register a password for an address they don't own. If
          // its real owner arrives through Google before it was verified, that
          // password must not survive the link.
          before: async (newAccount) => {
            if (newAccount.providerId !== "google") {
              return;
            }
            const [owner] = await database
              .select({ emailVerified: user.emailVerified })
              .from(user)
              .where(eq(user.id, newAccount.userId))
              .limit(1);
            if (owner && !owner.emailVerified) {
              await database
                .delete(account)
                .where(
                  and(
                    eq(account.userId, newAccount.userId),
                    eq(account.providerId, "credential")
                  )
                );
            }
          },
        },
      },
      user: {
        create: {
          before: (newUser) => {
            const normalizedEmail = canonicalizeEmail(newUser.email);
            const nextRole = adminEmails.has(newUser.email.toLowerCase())
              ? "admin"
              : newUser.role;
            return Promise.resolve({
              data: {
                ...newUser,
                normalizedEmail,
                ...(nextRole ? { role: nextRole } : {}),
              },
            });
          },
        },
      },
    },
    // Keep the folio's disabled auth paths so user management stays gated.
    disabledPaths: [
      "/token",
      "/admin/ban-user",
      "/admin/create-user",
      "/admin/get-user",
      "/admin/has-permission",
      "/admin/impersonate-user",
      "/admin/list-user-sessions",
      "/admin/list-users",
      "/admin/remove-user",
      "/admin/revoke-user-session",
      "/admin/revoke-user-sessions",
      "/admin/set-role",
      "/admin/set-user-password",
      "/admin/stop-impersonating",
      "/admin/unban-user",
      "/admin/update-user",
    ],
    emailAndPassword: {
      enabled: true,
      onExistingUserSignUp: async ({ user: existingUser }) => {
        if (emailSender) {
          await emailSender
            .sendExistingAccountAlert({
              email: existingUser.email,
              loginUrl: `${webOrigin}/login?mode=signin`,
            })
            .catch((err) => {
              console.error(
                "[auth] existing-account alert email error:",
                err instanceof Error ? err.message : err
              );
            });
        }
      },
      requireEmailVerification: true,
    },
    emailVerification: {
      autoSignInAfterVerification: true,
      sendOnSignIn: true,
      sendOnSignUp: true,
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sign-up/email") {
          const botCheck = validateAntiBotSignals(
            ctx.request,
            trustedOriginList
          );
          if (!botCheck.ok) {
            throw new APIError("BAD_REQUEST", { message: botCheck.message });
          }

          const rawEmail =
            typeof ctx.body?.email === "string" ? ctx.body.email : "";
          const emailCheck = validateSignupEmail(rawEmail);
          if (!emailCheck.ok) {
            throw new APIError("BAD_REQUEST", { message: emailCheck.message });
          }

          const [existing] = await database
            .select({ id: user.id })
            .from(user)
            .where(eq(user.normalizedEmail, emailCheck.canonicalEmail))
            .limit(1);

          if (existing) {
            throw new APIError("BAD_REQUEST", {
              message:
                "An account with this email already exists. Please sign in or use Google.",
            });
          }
        } else if (ctx.path === "/email-otp/send-verification-otp") {
          const origin = ctx.request?.headers.get("origin");
          if (origin && !isTrustedOrigin(origin, trustedOriginList)) {
            throw new APIError("FORBIDDEN", {
              message: "Untrusted request origin.",
            });
          }
        }
      }),
    },
    plugins: [
      admin({
        ac,
        adminRoles: ["admin"],
        defaultRole: "user",
        roles: KIRA_ROLES,
      }),
      emailOTP({
        allowedAttempts: 5,
        // Prevent /sign-in/email-otp from creating accounts that bypass signup guards.
        disableSignUp: true,
        expiresIn: 600,
        otpLength: 6,
        overrideDefaultEmailVerification: true,
        sendVerificationOnSignUp: true,
        async sendVerificationOTP({ email, otp, type }) {
          if (!emailSender) {
            console.warn(
              `[auth] RESEND_API_KEY not configured; skipping ${type} OTP email for ${email}`
            );
            return;
          }
          await emailSender.sendVerificationOtpEmail({ email, otp, type });
        },
      }),
      jwt({ disableSettingJwtHeader: true }),
      oauthProvider({
        advertisedMetadata: {
          claims_supported: [
            "sub",
            "iss",
            "aud",
            "exp",
            "iat",
            "sid",
            "scope",
            "azp",
            "name",
            "picture",
            "preferred_username",
            "email",
            "email_verified",
            "https://kira.pics/role",
            "https://kira.pics/profile",
          ],
        },
        allowDynamicClientRegistration: false,
        allowInsecureRedirectUri: (url) =>
          process.env.NODE_ENV !== "production" &&
          (url.hostname === "localhost" || url.hostname === "127.0.0.1"),
        clientPrivileges: ({ user: currentUser }) =>
          isPrivilegedOAuthAdmin(
            currentUser as
              | {
                  email?: string | null;
                  emailVerified?: boolean | null;
                  role?: string | null;
                }
              | undefined
          ),
        clientReference: ({ user: currentUser }) =>
          isPrivilegedOAuthAdmin(
            currentUser as
              | {
                  email?: string | null;
                  emailVerified?: boolean | null;
                  role?: string | null;
                }
              | undefined
          )
            ? "kira-admin"
            : undefined,
        consentPage,
        customIdTokenClaims: ({ user: currentUser, scopes }) =>
          loadKiraOidcClaims(
            database,
            currentUser,
            scopes,
            profileOrigin,
            undefined,
            true
          ),
        customUserInfoClaims: ({
          user: currentUser,
          scopes,
          requestedClaims,
        }) =>
          loadKiraOidcClaims(
            database,
            currentUser,
            scopes,
            profileOrigin,
            requestedClaims
          ),
        loginPage,
        scopes: ["openid", "profile", "email", "offline_access"],
      }),
    ],
    rateLimit: {
      customRules: {
        "/email-otp/send-verification-otp": { max: 3, window: 600 },
        "/email-otp/verify-email": { max: 10, window: 600 },
        "/sign-in/email": { max: 10, window: 300 },
        "/sign-up/email": { max: 3, window: 600 },
      },
      enabled: process.env.NODE_ENV !== "test",
      storage: "database",
    },
    secret: env.BETTER_AUTH_SECRET,
    socialProviders:
      googleClientId && googleClientSecret
        ? {
            google: {
              clientId: googleClientId,
              clientSecret: googleClientSecret,
              prompt: "select_account",
            },
          }
        : undefined,
    trustedOrigins: (request) => {
      const origin = request?.headers.get("origin");
      if (origin && isTrustedOrigin(origin, trustedOriginList)) {
        return [...trustedOriginList, origin];
      }
      return trustedOriginList;
    },
    user: {
      additionalFields: {
        normalizedEmail: {
          input: false,
          required: false,
          type: "string",
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type Session = Auth["$Infer"]["Session"];
