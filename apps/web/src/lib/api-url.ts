const DEFAULT_INTERNAL_SERVER_URL = "http://127.0.0.1:3002";
const DEFAULT_PROFILE_ORIGIN = "https://portfolio.kira.pics";
const TRAILING_SLASH_RE = /\/+$/;

/** Internal server origin used by Server Components and health checks. */
export function getInternalServerOrigin(): string {
  return (
    process.env.SERVER_INTERNAL_URL || DEFAULT_INTERNAL_SERVER_URL
  ).replace(TRAILING_SLASH_RE, "");
}

/** Public profile origin for links back to the portfolio (`PROFILE_ORIGIN`). */
export function getProfileOrigin(): string {
  const configured =
    process.env.NEXT_PUBLIC_PROFILE_ORIGIN || process.env.PROFILE_ORIGIN;
  if (!configured) {
    return DEFAULT_PROFILE_ORIGIN;
  }
  return configured.replace(TRAILING_SLASH_RE, "");
}

/**
 * Resolves the base URL for `/api` calls.
 * In the browser, default to same-origin `/api` so Next.js proxies cleanly.
 * On the server, call the internal server directly (`http://127.0.0.1:3002/api`).
 */
export function getApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    const raw = process.env.NEXT_PUBLIC_SERVER_URL?.trim();
    if (!raw) {
      return `${window.location.origin}/api`;
    }
    const normalized = raw.replace(TRAILING_SLASH_RE, "");
    return normalized.startsWith("/")
      ? `${window.location.origin}${normalized}`
      : normalized;
  }
  return `${getInternalServerOrigin()}/api`;
}

/** Checks whether the backend server behind the web app is reachable. */
export async function checkBackendHealth(timeoutMs = 2500): Promise<boolean> {
  try {
    const response = await fetch(`${getInternalServerOrigin()}/healthz`, {
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** Fetches a JSON endpoint from the internal server with a short timeout. */
export async function fetchInternalJson<T>(
  path: string,
  options?: {
    cookieHeader?: string;
    timeoutMs?: number;
  }
): Promise<
  | { data: T; ok: true; status: number }
  | { error: string; ok: false; status: number; unreachable: boolean }
> {
  const url = `${getInternalServerOrigin()}${path.startsWith("/") ? path : `/${path}`}`;
  try {
    const response = await fetch(url, {
      cache: "no-store",
      headers: options?.cookieHeader
        ? { cookie: options.cookieHeader }
        : undefined,
      signal: AbortSignal.timeout(options?.timeoutMs ?? 3000),
    });
    if (response.status >= 500) {
      return {
        error: "Kira accounts is having trouble right now.",
        ok: false,
        status: response.status,
        unreachable: true,
      };
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      return {
        error: body?.error ?? response.statusText ?? "Request failed.",
        ok: false,
        status: response.status,
        unreachable: false,
      };
    }
    const data = (await response.json()) as T;
    return { data, ok: true, status: response.status };
  } catch {
    return {
      error: "Kira accounts is unreachable.",
      ok: false,
      status: 503,
      unreachable: true,
    };
  }
}

/** Turns a browser fetch failure into a friendly message and flags outages. */
export async function clientApiFetch<T>(
  path: string,
  init?: RequestInit
): Promise<
  | { data: T; ok: true; status: number }
  | { error: string; ok: false; status: number; unreachable: boolean }
> {
  const url = path.startsWith("/") ? path : `/api/${path}`;
  try {
    const response = await fetch(url, {
      credentials: "include",
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      },
    });
    if (response.status >= 500) {
      return {
        error: "Kira accounts is having trouble right now.",
        ok: false,
        status: response.status,
        unreachable: true,
      };
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        error?: string;
        message?: string;
      } | null;
      return {
        error:
          body?.error ??
          body?.message ??
          response.statusText ??
          "Request failed.",
        ok: false,
        status: response.status,
        unreachable: false,
      };
    }
    const data = (await response.json()) as T;
    return { data, ok: true, status: response.status };
  } catch {
    return {
      error: "Kira accounts is having trouble right now.",
      ok: false,
      status: 0,
      unreachable: true,
    };
  }
}
