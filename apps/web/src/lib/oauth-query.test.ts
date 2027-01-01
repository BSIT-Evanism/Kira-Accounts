import { describe, expect, test } from "bun:test";
import {
  buildGoogleCallbackPath,
  buildGoogleErrorCallbackPath,
  buildSwitchAccountLoginPath,
  formatAuthError,
  formatRedirectTarget,
  hasSignedOAuthQuery,
  resolveInitialAuthMode,
  safeHttpsHref,
  stripAuthErrorParam,
} from "./oauth-query";

const SIGNED_QUERY =
  "?client_id=forms-client&redirect_uri=https%3A%2F%2Fforms.kira.pics%2Fapi%2Fauth%2Fcallback%2Fkira&response_type=code&scope=openid+profile+email&state=xyz&sig=deadbeef&ba_param=client_id&ba_param=sig";

describe("oauth-query helpers", () => {
  test("detects signed OAuth queries only when client_id and sig are present", () => {
    expect(hasSignedOAuthQuery(SIGNED_QUERY)).toBe(true);
    expect(hasSignedOAuthQuery("client_id=abc")).toBe(false);
    expect(hasSignedOAuthQuery("sig=deadbeef")).toBe(false);
    expect(hasSignedOAuthQuery("")).toBe(false);
    expect(hasSignedOAuthQuery(null)).toBe(false);
  });

  test("resolves initial auth mode honoring prompt=create and mode=signup", () => {
    expect(resolveInitialAuthMode(`${SIGNED_QUERY}&prompt=create`)).toBe(
      "signup"
    );
    expect(resolveInitialAuthMode("?mode=signup")).toBe("signup");
    expect(resolveInitialAuthMode(SIGNED_QUERY)).toBe("signin");
    expect(resolveInitialAuthMode("?mode=signin")).toBe("signin");
    expect(resolveInitialAuthMode("")).toBe("signin");
  });

  test("strips only error param while keeping signed OAuth params intact", () => {
    const cleaned = stripAuthErrorParam(`${SIGNED_QUERY}&error=access_denied`);
    const params = new URLSearchParams(cleaned);
    expect(params.has("error")).toBe(false);
    expect(params.get("client_id")).toBe("forms-client");
    expect(params.get("sig")).toBe("deadbeef");
    expect(params.getAll("ba_param")).toEqual(["client_id", "sig"]);
  });

  test("preserves signed OAuth query in Google callback and error callback paths", () => {
    const callback = buildGoogleCallbackPath(`${SIGNED_QUERY}&error=old`);
    expect(callback.startsWith("/login?")).toBe(true);
    expect(callback).toContain("client_id=forms-client");
    expect(callback).toContain("sig=deadbeef");
    expect(callback).not.toContain("error=old");

    const errorCallback = buildGoogleErrorCallbackPath(SIGNED_QUERY);
    expect(errorCallback.startsWith("/login?")).toBe(true);
    expect(errorCallback).toContain("sig=deadbeef");
  });

  test("uses safe next path for non-OAuth Google callbacks", () => {
    expect(buildGoogleCallbackPath("?next=%2Fadmin%2Foauth")).toBe(
      "/admin/oauth"
    );
    expect(buildGoogleCallbackPath("?next=https%3A%2F%2Fevil.example")).toBe(
      "/"
    );
    expect(buildGoogleErrorCallbackPath("?next=%2Fadmin%2Foauth")).toBe(
      "/login?mode=signin&next=%2Fadmin%2Foauth"
    );
    expect(buildGoogleErrorCallbackPath("")).toBe("/login?mode=signin");
  });

  test("builds switch-account login path safely", () => {
    expect(
      buildSwitchAccountLoginPath("/oauth/consent?client_id=a&sig=b")
    ).toBe(
      `/login?mode=signin&next=${encodeURIComponent("/oauth/consent?client_id=a&sig=b")}`
    );
    expect(buildSwitchAccountLoginPath("https://evil.example")).toBe(
      "/login?mode=signin&next=%2F"
    );
  });

  test("allows only https links in safeHttpsHref", () => {
    expect(safeHttpsHref("https://forms.kira.pics/privacy")).toBe(
      "https://forms.kira.pics/privacy"
    );
    expect(safeHttpsHref("http://forms.kira.pics")).toBeNull();
    expect(safeHttpsHref("javascript:alert(1)")).toBeNull();
    expect(safeHttpsHref(null)).toBeNull();
  });

  test("formats redirect targets to their host", () => {
    expect(
      formatRedirectTarget("https://forms.kira.pics/api/auth/callback/kira")
    ).toBe("forms.kira.pics");
    expect(
      formatRedirectTarget("http://127.0.0.1:3005/api/auth/callback/kira")
    ).toBe("127.0.0.1:3005");
    expect(formatRedirectTarget("kira://callback")).toBe("kira://callback");
  });

  test("formats known auth error codes", () => {
    expect(formatAuthError("access_denied")).toContain("cancelled");
    expect(formatAuthError("account_not_linked")).toContain("already exists");
    expect(formatAuthError("email_mismatch")).toContain("does not match");
    expect(formatAuthError("unknown_code")).toContain("try again");
  });
});
