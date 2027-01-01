import { afterEach, describe, expect, mock, test } from "bun:test";
import { followRedirect } from "./follow-redirect";

const originalWindow = globalThis.window;
const assign = mock((_url: string) => undefined);

function stubWindow() {
  assign.mockClear();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { location: { assign } },
  });
}

describe("followRedirect", () => {
  afterEach(() => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: originalWindow,
    });
  });

  test("leaves a redirect the auth client already follows alone", () => {
    stubWindow();
    expect(followRedirect({ redirect: true, url: "https://app.test/cb" })).toBe(
      true
    );
    expect(assign).not.toHaveBeenCalled();
  });

  test("navigates once when the auth client does not", () => {
    stubWindow();
    expect(followRedirect({ url: "https://app.test/cb" })).toBe(true);
    expect(assign).toHaveBeenCalledTimes(1);
  });

  test("reports a missing URL", () => {
    stubWindow();
    expect(followRedirect(null)).toBe(false);
    expect(followRedirect({ redirect: true })).toBe(false);
  });
});
