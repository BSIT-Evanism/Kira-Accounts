import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminOAuthApps } from "@/components/admin-oauth-apps";
import { ServiceUnavailable } from "@/components/service-unavailable";
import { checkBackendHealth, fetchInternalJson } from "@/lib/api-url";

export const dynamic = "force-dynamic";

export default async function AdminOAuthPage() {
  const healthy = await checkBackendHealth();
  if (!healthy) {
    return <ServiceUnavailable />;
  }

  const requestHeaders = await headers();
  const cookieHeader = requestHeaders.get("cookie") ?? "";

  const probe = await fetchInternalJson<{ clients?: unknown[] }>(
    "/api/admin/oauth-clients",
    { cookieHeader }
  );

  if (!probe.ok) {
    if (probe.unreachable) {
      return <ServiceUnavailable />;
    }
    if (probe.status === 401) {
      redirect("/login?mode=signin&next=%2Fadmin%2Foauth" as "/login");
    }
    return (
      <main className="auth-page">
        <div className="auth-card">
          <div className="auth-form">
            <h1>Access denied</h1>
            <p className="auth-copy">
              You need the <code>oauth.manage</code> permission to manage OAuth
              clients.
            </p>
            <Link className="button button-primary w-full" href="/">
              Back to account
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return <AdminOAuthApps />;
}
