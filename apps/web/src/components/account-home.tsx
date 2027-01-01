"use client";

import {
  ExternalLink,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { AuthLoader } from "@/components/auth-loader";
import { ErrorBanner } from "@/components/error-banner";
import { ServiceUnavailable } from "@/components/service-unavailable";
import { clientApiFetch } from "@/lib/api-url";
import { authClient } from "@/lib/auth-client";
import { safeHttpsHref } from "@/lib/oauth-query";
import { getPrimaryRoleLabel } from "@/lib/permissions";

export interface AccountUser {
  email: string;
  emailVerified?: boolean | null;
  id: string;
  image?: string | null;
  name: string;
  role?: string | null;
}

/** One row of `GET /api/account/apps`. */
export interface AuthorizedApp {
  clientId: string;
  name: string;
  scopes: string[];
  uri: string | null;
}

const SCOPE_LABELS: Record<string, string> = {
  email: "Your email",
  offline_access: "Stays signed in",
  openid: "Your Kira ID",
  profile: "Your profile",
};

export function AccountHome({
  canManageOAuth,
  profileOrigin,
  user,
}: {
  canManageOAuth: boolean;
  profileOrigin: string;
  user: AccountUser;
}) {
  const router = useRouter();
  const [apps, setApps] = useState<AuthorizedApp[]>([]);
  const [loadingApps, setLoadingApps] = useState(true);
  const [appsError, setAppsError] = useState("");
  const [unreachable, setUnreachable] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const loadApps = useCallback(async () => {
    setLoadingApps(true);
    setAppsError("");
    const result = await clientApiFetch<{ apps: AuthorizedApp[] }>(
      "/api/account/apps"
    );
    if (!result.ok) {
      if (result.unreachable) {
        setUnreachable(true);
      } else if (result.status === 401) {
        router.replace("/login");
      } else {
        setAppsError(result.error || "Could not load authorized apps.");
      }
      setLoadingApps(false);
      return;
    }
    setApps(result.data.apps);
    setUnreachable(false);
    setLoadingApps(false);
  }, [router]);

  useEffect(() => {
    loadApps();
  }, [loadApps]);

  const handleRevoke = useCallback(async (clientId: string, name: string) => {
    if (!clientId) {
      return;
    }
    setRevokingId(clientId);
    const result = await clientApiFetch<{ ok?: boolean }>(
      `/api/account/apps/${encodeURIComponent(clientId)}`,
      { method: "DELETE" }
    );
    if (!result.ok) {
      if (result.unreachable) {
        setUnreachable(true);
      } else {
        toast.error(result.error || `Could not revoke access for ${name}.`);
      }
      setRevokingId(null);
      return;
    }
    setApps((prev) => prev.filter((item) => item.clientId !== clientId));
    toast.success(`Revoked access for ${name}.`);
    setRevokingId(null);
  }, []);

  const handleSignOut = useCallback(async () => {
    setSigningOut(true);
    const { error } = await authClient.signOut();
    if (error) {
      toast.error(error.message || "Could not sign out. Try again.");
      setSigningOut(false);
      return;
    }
    router.replace("/login");
    router.refresh();
  }, [router]);

  const handleDismissAppsError = useCallback(() => setAppsError(""), []);

  const handleRevokeClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      const { clientId, clientName } = event.currentTarget.dataset;
      if (clientId) {
        handleRevoke(clientId, clientName || clientId);
      }
    },
    [handleRevoke]
  );

  if (unreachable) {
    return <ServiceUnavailable />;
  }

  let appsContent: React.ReactNode;
  if (loadingApps) {
    appsContent = <AuthLoader label="Loading authorized apps…" />;
  } else if (apps.length === 0) {
    appsContent = (
      <div className="rounded-2xl border border-[var(--kira-line)] border-dashed px-4 py-8 text-center">
        <p className="m-0 font-semibold text-sm">No authorized apps yet</p>
        <p className="muted-copy">
          When you sign in to another Kira app, it will appear here so you can
          revoke access anytime.
        </p>
      </div>
    );
  } else {
    appsContent = (
      <ul className="m-0 grid list-none gap-3 p-0">
        {apps.map((app) => {
          const { clientId: id, name, scopes } = app;
          const uri = safeHttpsHref(app.uri);
          const isBusy = revokingId === id;

          return (
            <li
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--kira-line)] bg-[var(--kira-surface-panel)] p-4"
              key={id}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <KeyRound aria-hidden="true" size={15} />
                  <strong className="text-sm">{name}</strong>
                  {uri ? (
                    <a
                      className="inline-flex min-h-[28px] items-center gap-1 text-[var(--kira-ink-soft)] text-xs underline underline-offset-2"
                      href={uri}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      <span>{new URL(uri).host}</span>
                    </a>
                  ) : null}
                </div>
                {scopes.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {scopes.map((scope) => (
                      <span className="status-pill" key={scope}>
                        {SCOPE_LABELS[scope] ?? scope}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>

              <button
                className="button button-danger"
                data-client-id={id}
                data-client-name={name}
                disabled={isBusy || !id}
                onClick={handleRevokeClick}
                type="button"
              >
                <Trash2 aria-hidden="true" size={15} />
                <span>{isBusy ? "Revoking…" : "Revoke access"}</span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  const roleLabel = getPrimaryRoleLabel(user.role);
  const safeAvatar = safeHttpsHref(user.image);
  const safePortfolioUrl = safeHttpsHref(profileOrigin) ?? profileOrigin;

  return (
    <main className="account-page">
      <div className="grid gap-5">
        <section className="panel-card">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-4">
              <div className="flex h-14 w-14 flex-none items-center justify-center overflow-hidden rounded-2xl border border-[var(--kira-line)] bg-[var(--sun-soft)] font-bold text-[var(--kira-ink)] text-xl">
                {safeAvatar ? (
                  // biome-ignore lint/performance/noImgElement: optional user avatar from trusted account session
                  <img
                    alt=""
                    className="h-full w-full object-cover"
                    height={56}
                    src={safeAvatar}
                    width={56}
                  />
                ) : (
                  <span>{user.name.slice(0, 1).toUpperCase()}</span>
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="m-0 font-[family-name:var(--kira-display)] font-bold text-2xl leading-tight">
                    {user.name}
                  </h1>
                  {roleLabel === "user" ? null : (
                    <span className="status-pill is-active">{roleLabel}</span>
                  )}
                </div>
                <p className="m-0 mt-1 truncate text-[var(--kira-ink-soft)] text-sm">
                  {user.email}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <a
                className="button button-secondary"
                href={safePortfolioUrl}
                rel="noopener noreferrer"
                target="_blank"
              >
                <span>Open portfolio</span>
                <ExternalLink aria-hidden="true" size={15} />
              </a>
              {canManageOAuth ? (
                <Link className="button button-secondary" href="/admin/oauth">
                  <ShieldCheck aria-hidden="true" size={15} />
                  <span>Manage OAuth apps</span>
                </Link>
              ) : null}
              <button
                className="button button-secondary"
                disabled={signingOut}
                onClick={handleSignOut}
                type="button"
              >
                <LogOut aria-hidden="true" size={15} />
                <span>{signingOut ? "Signing out…" : "Sign out"}</span>
              </button>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="authorized-apps-heading"
          className="panel-card"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2
                className="m-0 font-[family-name:var(--kira-display)] font-bold text-xl"
                id="authorized-apps-heading"
              >
                Authorized apps
              </h2>
              <p className="muted-copy">
                Apps allowed to sign you in with your Kira account.
              </p>
            </div>
            <button
              className="button button-secondary"
              disabled={loadingApps}
              onClick={loadApps}
              type="button"
            >
              <RefreshCw aria-hidden="true" size={15} />
              <span>Refresh</span>
            </button>
          </div>

          <div className="mt-4">
            {appsError ? (
              <ErrorBanner
                message={appsError}
                onDismiss={handleDismissAppsError}
              />
            ) : null}

            {appsContent}
          </div>
        </section>
      </div>
    </main>
  );
}
