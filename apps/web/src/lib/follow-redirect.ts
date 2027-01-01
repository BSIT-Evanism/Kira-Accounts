/**
 * Goes to the URL an OAuth call returned, unless the auth client is already on
 * its way there. It follows `redirect: true` by itself, and navigating again
 * would send the one-time code twice, so the app would reject the second one.
 * Returns false when there is no URL to go to.
 */
export function followRedirect(data: unknown): boolean {
  const result = data as { redirect?: boolean; url?: string } | null;
  if (!result?.url) {
    return false;
  }
  if (!result.redirect) {
    window.location.assign(result.url);
  }
  return true;
}
