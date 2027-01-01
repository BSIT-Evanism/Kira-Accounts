/** Stands in for the current site, so only the resolved origin matters. */
const SAME_SITE = "https://same-site.invalid";

/**
 * Validates that a `next` redirect parameter stays within the current site
 * (relative path starting with `/`), preventing open redirects. The URL parser
 * decides, because browsers read `\` as `/` and drop tabs and newlines.
 */
export function resolveSafeNextPath(
  rawNext: string | null | undefined,
  fallback = "/"
): string {
  if (!rawNext) {
    return fallback;
  }
  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    new URL(trimmed, SAME_SITE).origin !== SAME_SITE
  ) {
    return fallback;
  }
  return trimmed;
}
