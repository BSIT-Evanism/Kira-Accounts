import { resolveSafeNextPath } from "./safe-redirect";

/** Returns true when a query string carries a signed Better Auth OAuth request. */
export function hasSignedOAuthQuery(
  input: string | URLSearchParams | null | undefined
): boolean {
  if (!input) {
    return false;
  }
  const params =
    typeof input === "string"
      ? new URLSearchParams(input.startsWith("?") ? input.slice(1) : input)
      : input;
  return Boolean(params.get("client_id")?.trim() && params.get("sig")?.trim());
}

/** Picks the initial form mode (`signin` or `signup`) from `/login` search params. */
export function resolveInitialAuthMode(
  input: string | URLSearchParams | null | undefined
): "signin" | "signup" {
  if (!input) {
    return "signin";
  }
  const params =
    typeof input === "string"
      ? new URLSearchParams(input.startsWith("?") ? input.slice(1) : input)
      : input;

  if (params.get("prompt") === "create" || params.get("mode") === "signup") {
    return "signup";
  }
  if (params.get("mode") === "signin") {
    return "signin";
  }
  return "signin";
}

/** Removes a transient `error` param while keeping every signed OAuth param intact. */
export function stripAuthErrorParam(search: string): string {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search
  );
  if (!params.has("error")) {
    return params.toString();
  }
  params.delete("error");
  return params.toString();
}

/**
 * Builds the `errorCallbackURL` for Google sign-in, preserving either the
 * signed OAuth query or the safe `next` path so the user never loses context.
 */
export function buildGoogleErrorCallbackPath(
  search: string,
  fallbackNext = "/"
): string {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search
  );
  if (hasSignedOAuthQuery(params)) {
    params.delete("error");
    return `/login?${params.toString()}`;
  }
  const rawNext = params.get("next");
  if (!rawNext) {
    return "/login?mode=signin";
  }
  const safeNext = resolveSafeNextPath(rawNext, fallbackNext);
  return `/login?mode=signin&next=${encodeURIComponent(safeNext)}`;
}

/**
 * Builds the `callbackURL` for Google sign-in.
 * When a signed OAuth query is active, return to `/login` with those params
 * so the flow can continue if the server doesn't intercept the callback first.
 */
export function buildGoogleCallbackPath(
  search: string,
  fallbackNext = "/"
): string {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search
  );
  if (hasSignedOAuthQuery(params)) {
    params.delete("error");
    return `/login?${params.toString()}`;
  }
  return resolveSafeNextPath(params.get("next"), fallbackNext);
}

/** Builds a `/login` link that preserves a `returnTo` path for account switching. */
export function buildSwitchAccountLoginPath(returnTo: string): string {
  const safeReturnTo = resolveSafeNextPath(returnTo, "/");
  return `/login?mode=signin&next=${encodeURIComponent(safeReturnTo)}`;
}

/** Returns a safe `https://` URL string or `null` for any other protocol or invalid input. */
export function safeHttpsHref(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/** Formats an OAuth redirect URI to show its host cleanly in the UI. */
export function formatRedirectTarget(redirectUri: string): string {
  try {
    const parsed = new URL(redirectUri);
    if (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      parsed.host
    ) {
      return parsed.host;
    }
  } catch {
    // Fall back to the raw URI for custom schemes.
  }
  return redirectUri;
}

/** Maps common OAuth/auth error query codes to plain-language messages. */
export function formatAuthError(code: string): string {
  if (code === "account_not_linked") {
    return "An account with this email already exists. Sign in with your password instead.";
  }
  if (code === "email_doesn't_match" || code === "email_mismatch") {
    return "Your Google account email does not match your Kira account email.";
  }
  if (code === "access_denied") {
    return "Google sign-in was cancelled.";
  }
  return "Could not complete sign-in. Please try again.";
}
