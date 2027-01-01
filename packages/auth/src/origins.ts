/**
 * Origins allowed to make credentialed or state-changing requests to the
 * accounts server. In production and test, only explicitly configured origins
 * are trusted (host-only cookies; never wildcard `*.vercel.app` or arbitrary
 * subdomains).
 */
export function isTrustedOrigin(
  origin: string | null | undefined,
  configuredOrigins: readonly string[]
): boolean {
  if (!origin) {
    return false;
  }
  if (configuredOrigins.includes(origin)) {
    return true;
  }
  try {
    const { protocol, hostname } = new URL(origin);
    if (
      process.env.NODE_ENV === "development" &&
      protocol === "http:" &&
      (hostname === "localhost" || hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
