import { describe, expect, test } from "bun:test";
import { resolveSafeNextPath } from "./safe-redirect";

describe("resolveSafeNextPath", () => {
  test("falls back when empty or missing", () => {
    expect(resolveSafeNextPath(null)).toBe("/");
    expect(resolveSafeNextPath(undefined)).toBe("/");
    expect(resolveSafeNextPath("")).toBe("/");
    expect(resolveSafeNextPath("   ", "/login")).toBe("/login");
  });

  test("allows same-site relative paths with queries and hashes", () => {
    expect(resolveSafeNextPath("/oauth/consent?client_id=abc&sig=123")).toBe(
      "/oauth/consent?client_id=abc&sig=123"
    );
    expect(resolveSafeNextPath("/admin/oauth#clients")).toBe(
      "/admin/oauth#clients"
    );
    expect(resolveSafeNextPath("  /admin/oauth  ")).toBe("/admin/oauth");
  });

  test("rejects external, protocol-relative, backslash and javascript URLs", () => {
    expect(resolveSafeNextPath("https://evil.example/phish")).toBe("/");
    expect(resolveSafeNextPath("//evil.example/phish")).toBe("/");
    expect(resolveSafeNextPath("/\\evil.example/phish")).toBe("/");
    expect(resolveSafeNextPath("javascript:alert(1)")).toBe("/");
    expect(resolveSafeNextPath("oauth/consent")).toBe("/");
  });
});
