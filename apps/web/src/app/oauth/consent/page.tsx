import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ServiceUnavailable } from "@/components/service-unavailable";
import { fetchInternalJson } from "@/lib/api-url";
import { buildSwitchAccountLoginPath } from "@/lib/oauth-query";
import {
  type ConsentAccount,
  ConsentCard,
  type ConsentClientInfo,
} from "./consent-card";
import "./consent.css";

export const dynamic = "force-dynamic";

interface ConsentContextResponse {
  claims: string[];
  client: ConsentClientInfo;
  clientId: string;
  redirectUri: string;
  scope: string;
}

interface SessionResponse {
  user?: ConsentAccount | null;
}

function toSearchString(
  raw: Record<string, string | string[] | undefined>
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        params.append(key, item);
      }
    } else if (typeof value === "string") {
      params.append(key, value);
    }
  }
  return params.toString();
}

export default async function OAuthConsentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const qs = toSearchString(await searchParams);
  const requestHeaders = await headers();
  const cookieHeader = requestHeaders.get("cookie") ?? "";

  if (!qs) {
    return (
      <main className="auth-page">
        <div className="auth-card">
          <div className="auth-form">
            <h1>Invalid authorization request</h1>
            <p className="auth-copy">
              This sign-in link is missing required OAuth parameters. Return to
              the application and try again.
            </p>
            <Link className="button button-primary w-full" href="/">
              Back to Kira Accounts
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const contextResult = await fetchInternalJson<ConsentContextResponse>(
    `/api/oauth/consent-context?${qs}`,
    { cookieHeader }
  );

  if (!contextResult.ok) {
    if (contextResult.unreachable) {
      return <ServiceUnavailable />;
    }
    const returnTo = `/oauth/consent?${qs}`;
    if (contextResult.status === 401) {
      redirect(buildSwitchAccountLoginPath(returnTo) as "/login");
    }
    return (
      <main className="auth-page">
        <div className="auth-card">
          <div className="auth-form">
            <h1>Authorization request expired</h1>
            <p className="auth-copy">
              {contextResult.error ||
                "This authorization request is invalid or has expired. Return to the app and start sign-in again."}
            </p>
            <Link className="button button-primary w-full" href="/">
              Back to Kira Accounts
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const sessionResult = await fetchInternalJson<SessionResponse | null>(
    "/api/auth/get-session",
    { cookieHeader }
  );

  if (!sessionResult.ok) {
    if (sessionResult.unreachable) {
      return <ServiceUnavailable />;
    }
    const returnTo = `/oauth/consent?${qs}`;
    redirect(buildSwitchAccountLoginPath(returnTo) as "/login");
  }

  const user = sessionResult.data?.user;
  const returnTo = `/oauth/consent?${qs}`;
  if (!user) {
    redirect(buildSwitchAccountLoginPath(returnTo) as "/login");
  }

  return (
    <main className="auth-page">
      <div className="auth-card">
        <ConsentCard
          account={user}
          claims={contextResult.data.claims}
          client={contextResult.data.client}
          redirectUri={contextResult.data.redirectUri}
          returnTo={returnTo}
          scope={contextResult.data.scope}
        />
      </div>
    </main>
  );
}
