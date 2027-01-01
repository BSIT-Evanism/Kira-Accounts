import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AccountHome, type AccountUser } from "@/components/account-home";
import { ServiceUnavailable } from "@/components/service-unavailable";
import {
  checkBackendHealth,
  fetchInternalJson,
  getProfileOrigin,
} from "@/lib/api-url";

export const dynamic = "force-dynamic";

interface SessionResponse {
  user?: AccountUser | null;
}

export default async function HomePage() {
  const healthy = await checkBackendHealth();
  if (!healthy) {
    return <ServiceUnavailable />;
  }

  const requestHeaders = await headers();
  const cookieHeader = requestHeaders.get("cookie") ?? "";

  const sessionResult = await fetchInternalJson<SessionResponse | null>(
    "/api/auth/get-session",
    { cookieHeader }
  );

  if (!sessionResult.ok) {
    if (sessionResult.unreachable) {
      return <ServiceUnavailable />;
    }
    redirect("/login");
  }

  const user = sessionResult.data?.user;
  if (!user) {
    redirect("/login");
  }

  // Probe the admin endpoint to determine whether the signed-in staff member has oauth.manage.
  const adminProbe = await fetchInternalJson<{ clients?: unknown[] }>(
    "/api/admin/oauth-clients",
    { cookieHeader, timeoutMs: 2000 }
  );
  const canManageOAuth = adminProbe.ok;

  return (
    <AccountHome
      canManageOAuth={canManageOAuth}
      profileOrigin={getProfileOrigin()}
      user={user}
    />
  );
}
