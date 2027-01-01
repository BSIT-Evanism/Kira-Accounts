export const ACCOUNTS_ISSUER = "https://accounts.kira.pics/api/auth" as const;
export const ACCOUNTS_DISCOVERY_URL =
  "https://accounts.kira.pics/api/auth/.well-known/openid-configuration" as const;
export const ACCOUNTS_HEALTH_URL =
  "https://accounts.kira.pics/healthz" as const;

export const FOLIO_ISSUER = "https://portfolio.kira.pics/api/auth" as const;
export const FOLIO_DISCOVERY_URL =
  "https://portfolio.kira.pics/api/auth/.well-known/openid-configuration" as const;

export const PRIMARY_PROVIDER_ID = "kira" as const;
export const FALLBACK_PROVIDER_ID = "kira-folio" as const;

export const ALLOWED_KIRA_ISSUERS = [ACCOUNTS_ISSUER, FOLIO_ISSUER] as const;

export const DEFAULT_TIMEOUT_MS = 2000;
export const DEFAULT_HEALTHY_TTL_MS = 30_000;
export const DEFAULT_UNHEALTHY_TTL_MS = 10_000;

export type KiraProbeFailureReason =
  | "timeout"
  | "network_error"
  | "http_5xx"
  | "http_4xx"
  | "invalid_json"
  | "wrong_issuer";

export interface KiraProbeFailure {
  message: string;
  reason: KiraProbeFailureReason;
  status?: number;
}

export type KiraLoginResolution =
  | {
      cached: boolean;
      checkedAt: number;
      discoveryUrl: string;
      issuer: string;
      providerId: string;
      server: "primary";
      status: "ok";
    }
  | {
      cached: boolean;
      checkedAt: number;
      discoveryUrl: string;
      issuer: string;
      primaryFailure: KiraProbeFailure;
      providerId: string;
      server: "fallback";
      status: "ok";
    }
  | {
      cached: boolean;
      checkedAt: number;
      discoveryUrl: null;
      fallbackFailure: KiraProbeFailure;
      issuer: null;
      primaryFailure: KiraProbeFailure;
      providerId: null;
      server: null;
      status: "unavailable";
    };

export interface KiraPrimaryServerConfig {
  discoveryUrl?: string;
  healthUrl?: string;
  issuer?: string;
  providerId?: string;
}

export interface KiraFallbackServerConfig {
  discoveryUrl?: string;
  issuer?: string;
  providerId?: string;
}

export interface KiraLoginResolverOptions {
  allowedIssuers?: readonly string[];
  fallback?: KiraFallbackServerConfig;
  fetch?: typeof globalThis.fetch;
  healthyTtlMs?: number;
  now?: () => number;
  primary?: KiraPrimaryServerConfig;
  timeoutMs?: number;
  unhealthyTtlMs?: number;
}

export interface KiraLoginResolver {
  resetCache: () => void;
  resolve: () => Promise<KiraLoginResolution>;
}

type HealthProbeResult =
  | { clientErrorStatus?: number; ok: true }
  | { failure: KiraProbeFailure; ok: false };

type DiscoveryProbeResult =
  | { issuer: string; kind: "ok" }
  | { kind: "client_error"; status: number }
  | { failure: KiraProbeFailure; kind: "failed" };

interface CacheEntry {
  expiresAt: number;
  result: KiraLoginResolution;
}

export function isAllowedKiraIssuer(issuer: string): boolean {
  return issuer === ACCOUNTS_ISSUER || issuer === FOLIO_ISSUER;
}

function isAbortError(error: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) {
    return true;
  }
  if (error instanceof Error) {
    return error.name === "AbortError" || error.name === "TimeoutError";
  }
  return false;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function runWithTimeout<T>(
  timeoutMs: number,
  task: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    return await task(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function drainBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Ignore cleanup errors on already-closed streams.
  }
}

function classifyFetchError(
  error: unknown,
  signal: AbortSignal,
  url: string,
  timeoutMs: number
): KiraProbeFailure {
  if (isAbortError(error, signal)) {
    return {
      message: `Request to ${url} timed out after ${timeoutMs}ms`,
      reason: "timeout",
    };
  }
  return {
    message: `Network error fetching ${url}: ${errorMessage(error)}`,
    reason: "network_error",
  };
}

function probeHealth(
  fetchFn: typeof globalThis.fetch,
  url: string,
  timeoutMs: number
): Promise<HealthProbeResult> {
  return runWithTimeout(
    timeoutMs,
    async (signal): Promise<HealthProbeResult> => {
      let response: Response;
      try {
        response = await fetchFn(url, {
          headers: { Accept: "application/json" },
          method: "GET",
          signal,
        });
      } catch (error) {
        return {
          failure: classifyFetchError(error, signal, url, timeoutMs),
          ok: false,
        };
      }

      const { status } = response;
      await drainBody(response);

      if (status >= 500) {
        return {
          failure: {
            message: `Health check ${url} returned HTTP ${status}`,
            reason: "http_5xx",
            status,
          },
          ok: false,
        };
      }

      if (status >= 400) {
        return { clientErrorStatus: status, ok: true };
      }

      if (status >= 200 && status < 300) {
        return { ok: true };
      }

      return {
        failure: {
          message: `Health check ${url} returned unexpected HTTP ${status}`,
          reason: "http_5xx",
          status,
        },
        ok: false,
      };
    }
  );
}

function parseDiscoveryDocument(
  url: string,
  text: string,
  expectedIssuer: string,
  allowedIssuers: ReadonlySet<string>
): DiscoveryProbeResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      failure: {
        message: `Discovery ${url} returned malformed JSON`,
        reason: "invalid_json",
      },
      kind: "failed",
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      failure: {
        message: `Discovery ${url} JSON was not an object`,
        reason: "invalid_json",
      },
      kind: "failed",
    };
  }

  const { issuer } = parsed as Record<string, unknown>;
  if (typeof issuer !== "string" || issuer.trim().length === 0) {
    return {
      failure: {
        message: `Discovery ${url} is missing a valid issuer string`,
        reason: "wrong_issuer",
      },
      kind: "failed",
    };
  }

  if (issuer !== expectedIssuer || !allowedIssuers.has(issuer)) {
    return {
      failure: {
        message: `Discovery ${url} issuer "${issuer}" did not match expected "${expectedIssuer}"`,
        reason: "wrong_issuer",
      },
      kind: "failed",
    };
  }

  return { issuer, kind: "ok" };
}

function probeDiscovery(
  fetchFn: typeof globalThis.fetch,
  url: string,
  expectedIssuer: string,
  allowedIssuers: ReadonlySet<string>,
  timeoutMs: number
): Promise<DiscoveryProbeResult> {
  return runWithTimeout(
    timeoutMs,
    async (signal): Promise<DiscoveryProbeResult> => {
      let response: Response;
      try {
        response = await fetchFn(url, {
          headers: { Accept: "application/json" },
          method: "GET",
          signal,
        });
      } catch (error) {
        return {
          failure: classifyFetchError(error, signal, url, timeoutMs),
          kind: "failed",
        };
      }

      const { status } = response;

      if (status >= 500) {
        await drainBody(response);
        return {
          failure: {
            message: `Discovery ${url} returned HTTP ${status}`,
            reason: "http_5xx",
            status,
          },
          kind: "failed",
        };
      }

      if (status >= 400) {
        await drainBody(response);
        return { kind: "client_error", status };
      }

      if (status < 200 || status >= 300) {
        await drainBody(response);
        return {
          failure: {
            message: `Discovery ${url} returned unexpected HTTP ${status}`,
            reason: "http_5xx",
            status,
          },
          kind: "failed",
        };
      }

      let text: string;
      try {
        text = await response.text();
      } catch (error) {
        return {
          failure: classifyFetchError(error, signal, url, timeoutMs),
          kind: "failed",
        };
      }

      return parseDiscoveryDocument(url, text, expectedIssuer, allowedIssuers);
    }
  );
}

export function createKiraLoginResolver(
  options: KiraLoginResolverOptions = {}
): KiraLoginResolver {
  const primary = {
    discoveryUrl: options.primary?.discoveryUrl ?? ACCOUNTS_DISCOVERY_URL,
    healthUrl: options.primary?.healthUrl ?? ACCOUNTS_HEALTH_URL,
    issuer: options.primary?.issuer ?? ACCOUNTS_ISSUER,
    providerId: options.primary?.providerId ?? PRIMARY_PROVIDER_ID,
  };
  const fallback = {
    discoveryUrl: options.fallback?.discoveryUrl ?? FOLIO_DISCOVERY_URL,
    issuer: options.fallback?.issuer ?? FOLIO_ISSUER,
    providerId: options.fallback?.providerId ?? FALLBACK_PROVIDER_ID,
  };
  const allowedIssuers = new Set(
    options.allowedIssuers ?? [primary.issuer, fallback.issuer]
  );
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const healthyTtlMs = options.healthyTtlMs ?? DEFAULT_HEALTHY_TTL_MS;
  const unhealthyTtlMs = options.unhealthyTtlMs ?? DEFAULT_UNHEALTHY_TTL_MS;
  const now = options.now ?? (() => Date.now());
  const fetchFn = options.fetch ?? globalThis.fetch;

  let cache: CacheEntry | null = null;
  let inFlight: Promise<KiraLoginResolution> | null = null;

  async function runProbe(): Promise<KiraLoginResolution> {
    const [healthResult, primaryDiscovery] = await Promise.all([
      probeHealth(fetchFn, primary.healthUrl, timeoutMs),
      probeDiscovery(
        fetchFn,
        primary.discoveryUrl,
        primary.issuer,
        allowedIssuers,
        timeoutMs
      ),
    ]);

    let primaryFailure: KiraProbeFailure | null = null;

    if (!healthResult.ok) {
      primaryFailure = healthResult.failure;
    } else if (primaryDiscovery.kind === "failed") {
      primaryFailure = primaryDiscovery.failure;
    } else if (primaryDiscovery.kind === "client_error") {
      // A 4xx is not an outage and must not trigger the fallback.
      const checkedAt = now();
      const result: KiraLoginResolution = {
        cached: false,
        checkedAt,
        discoveryUrl: primary.discoveryUrl,
        issuer: primary.issuer,
        providerId: primary.providerId,
        server: "primary",
        status: "ok",
      };
      cache = { expiresAt: checkedAt + unhealthyTtlMs, result };
      return result;
    } else {
      const checkedAt = now();
      const result: KiraLoginResolution = {
        cached: false,
        checkedAt,
        discoveryUrl: primary.discoveryUrl,
        issuer: primaryDiscovery.issuer,
        providerId: primary.providerId,
        server: "primary",
        status: "ok",
      };
      cache = { expiresAt: checkedAt + healthyTtlMs, result };
      return result;
    }

    // Primary failed: probe only the folio's discovery document.
    const fallbackDiscovery = await probeDiscovery(
      fetchFn,
      fallback.discoveryUrl,
      fallback.issuer,
      allowedIssuers,
      timeoutMs
    );
    const checkedAt = now();

    if (fallbackDiscovery.kind === "ok") {
      const result: KiraLoginResolution = {
        cached: false,
        checkedAt,
        discoveryUrl: fallback.discoveryUrl,
        issuer: fallbackDiscovery.issuer,
        primaryFailure,
        providerId: fallback.providerId,
        server: "fallback",
        status: "ok",
      };
      cache = { expiresAt: checkedAt + unhealthyTtlMs, result };
      return result;
    }

    const fallbackFailure: KiraProbeFailure =
      fallbackDiscovery.kind === "client_error"
        ? {
            message: `Fallback discovery ${fallback.discoveryUrl} returned HTTP ${fallbackDiscovery.status}`,
            reason: "http_4xx",
            status: fallbackDiscovery.status,
          }
        : fallbackDiscovery.failure;

    const result: KiraLoginResolution = {
      cached: false,
      checkedAt,
      discoveryUrl: null,
      fallbackFailure,
      issuer: null,
      primaryFailure,
      providerId: null,
      server: null,
      status: "unavailable",
    };
    cache = { expiresAt: checkedAt + unhealthyTtlMs, result };
    return result;
  }

  return {
    resetCache() {
      cache = null;
    },
    resolve(): Promise<KiraLoginResolution> {
      if (cache && now() < cache.expiresAt) {
        return Promise.resolve({ ...cache.result, cached: true });
      }

      if (!inFlight) {
        inFlight = runProbe().finally(() => {
          inFlight = null;
        });
      }

      return inFlight;
    },
  };
}

export function resolveKiraLogin(
  options?: KiraLoginResolverOptions
): Promise<KiraLoginResolution> {
  return createKiraLoginResolver(options).resolve();
}
