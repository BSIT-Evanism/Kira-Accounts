"use client";

import {
  Clock,
  Fingerprint,
  KeyRound,
  Mail,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import {
  buildSwitchAccountLoginPath,
  formatRedirectTarget,
  safeHttpsHref,
} from "@/lib/oauth-query";
import { describePermissions, type PermissionKind } from "./permissions";

export interface ConsentClientInfo {
  client_id: string;
  client_name?: string | null;
  client_uri?: string | null;
  logo_uri?: string | null;
  policy_uri?: string | null;
  tos_uri?: string | null;
}

export interface ConsentAccount {
  email: string;
  image?: string | null;
  name: string;
}

type Pending = "allow" | "deny" | "switch" | null;

const icons: Record<PermissionKind, typeof Mail> = {
  email: Mail,
  identity: Fingerprint,
  offline: Clock,
  other: KeyRound,
  profile: UserRound,
};
const failed = "Could not finish signing in. Try again.";

function useConsent(returnTo: string) {
  const [pending, setPending] = useState<Pending>(null);

  const decide = useCallback(async (accept: boolean) => {
    setPending(accept ? "allow" : "deny");
    try {
      const { data, error } = await authClient.oauth2.consent({ accept });
      const url = (data as { url?: string } | null)?.url;
      if (error || !url) {
        throw new Error(error?.message || failed);
      }
      window.location.assign(url);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : failed);
      setPending(null);
    }
  }, []);

  const switchAccount = useCallback(async () => {
    setPending("switch");
    const { error } = await authClient.signOut();
    if (error) {
      toast.error(error.message || "Could not sign out. Try again.");
      setPending(null);
      return;
    }
    window.location.assign(buildSwitchAccountLoginPath(returnTo));
  }, [returnTo]);

  const allow = useCallback(() => decide(true), [decide]);
  const deny = useCallback(() => decide(false), [decide]);
  return { allow, deny, pending, switchAccount };
}

export function ConsentCard({
  account,
  claims,
  client,
  redirectUri,
  returnTo,
  scope,
}: {
  account: ConsentAccount;
  claims: string[];
  client: ConsentClientInfo;
  redirectUri: string;
  /** This consent page, so signing in with another account comes back here. */
  returnTo: string;
  scope: string;
}) {
  const { allow, deny, pending, switchAccount } = useConsent(returnTo);
  const appName = client.client_name?.trim() || client.client_id;
  const links = [
    { href: safeHttpsHref(client.client_uri), label: "Website" },
    { href: safeHttpsHref(client.tos_uri), label: "Terms" },
    { href: safeHttpsHref(client.policy_uri), label: "Privacy" },
  ].filter((link) => link.href);
  const busy = pending !== null;
  const safeAccountImage = safeHttpsHref(account.image);

  return (
    <div className="consent">
      {/* Never load a remote image straight from a client's logo_uri. */}
      <div aria-hidden="true" className="consent-pair">
        <span className="consent-tile">
          <b>{appName.slice(0, 1).toUpperCase()}</b>
        </span>
        <i />
        <span className="consent-tile is-kira">
          Kira<em>.</em>
        </span>
      </div>
      <h1>Sign in to {appName}?</h1>
      <p className="consent-lead">
        It’s asking to use your Kira account to sign you in.
      </p>

      <div className="consent-account">
        <span className="consent-avatar">
          {safeAccountImage ? (
            // biome-ignore lint/performance/noImgElement: optional user avatar from trusted account session
            <img alt="" height={38} src={safeAccountImage} width={38} />
          ) : (
            <b>{account.name.slice(0, 1).toUpperCase()}</b>
          )}
        </span>
        <span className="consent-who">
          <strong>{account.name}</strong>
          <small>{account.email}</small>
        </span>
        <button disabled={busy} onClick={switchAccount} type="button">
          {pending === "switch" ? "Switching…" : "Switch"}
        </button>
      </div>

      <h2>It will be able to</h2>
      <ul className="consent-list">
        {describePermissions(scope, claims).map(({ detail, kind, title }) => {
          const Icon = icons[kind];
          return (
            <li key={`${title}${detail}`}>
              <span className="consent-icon">
                <Icon aria-hidden="true" size={18} />
              </span>
              <span>
                <strong>{title}</strong>
                <small>{detail}</small>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="consent-safe">
        <ShieldCheck aria-hidden="true" size={18} />
        It never sees your password, and it can’t post or change anything on
        your Kira.
      </p>

      <button
        className="consent-allow"
        disabled={busy}
        onClick={allow}
        type="button"
      >
        {pending === "allow" ? "Taking you back…" : "Allow and continue"}
      </button>
      <button
        className="consent-deny"
        disabled={busy}
        onClick={deny}
        type="button"
      >
        {pending === "deny" ? "Cancelling…" : "Cancel"}
      </button>

      <p className="consent-foot">
        <span>
          Next, you’ll go to{" "}
          <strong>{formatRedirectTarget(redirectUri)}</strong>
        </span>
      </p>
      {links.length > 0 ? (
        <p className="consent-foot">
          {links.map(({ href, label }) => (
            <a
              href={href ?? undefined}
              key={label}
              rel="noopener noreferrer"
              target="_blank"
            >
              {label}
            </a>
          ))}
        </p>
      ) : null}
    </div>
  );
}
