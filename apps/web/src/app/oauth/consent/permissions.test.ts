import { describe, expect, test } from "bun:test";
import { describePermissions } from "./permissions";

describe("consent permissions", () => {
  test("explains each scope and keeps unknown ones visible", () => {
    const list = describePermissions("openid email  new:thing", []);
    expect(list.map((p) => p.kind)).toEqual(["identity", "email", "other"]);
    expect(list.at(-1)?.detail).toBe("new:thing");
  });

  test("lists profile fields asked for without the profile scope", () => {
    const list = describePermissions("openid", ["name", "picture", "sub"]);
    expect(list.at(-1)?.detail).toBe("Your display name, avatar");
  });

  test("does not repeat fields the profile scope already covers", () => {
    expect(describePermissions("profile", ["name"])).toHaveLength(1);
  });

  test("handles empty scope and unknown claims", () => {
    expect(describePermissions("", ["sub"])).toEqual([]);
  });
});
