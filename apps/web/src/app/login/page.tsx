import { LoginForms } from "@/components/login-forms";
import { ServiceUnavailable } from "@/components/service-unavailable";
import { checkBackendHealth } from "@/lib/api-url";
import { resolveInitialAuthMode } from "@/lib/oauth-query";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const healthy = await checkBackendHealth();
  if (!healthy) {
    return <ServiceUnavailable />;
  }

  const resolved = await searchParams;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(resolved)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        params.append(key, item);
      }
    } else if (typeof value === "string") {
      params.append(key, value);
    }
  }

  return <LoginForms initialMode={resolveInitialAuthMode(params)} />;
}
