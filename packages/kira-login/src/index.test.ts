import assert from "node:assert/strict";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, it } from "node:test";
import {
  ACCOUNTS_ISSUER,
  createKiraLoginResolver,
  FOLIO_ISSUER,
  isAllowedKiraIssuer,
} from "./index";

interface TestServer {
  counts: { discovery: number; health: number; total: number };
  discoveryUrl: string;
  healthUrl: string;
  issuer: string;
  stop: () => Promise<void>;
}

const activeServers: TestServer[] = [];

afterEach(async () => {
  const toStop = activeServers.splice(0, activeServers.length);
  await Promise.all(toStop.map((srv) => srv.stop()));
});

type RouteHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  issuer: string
) => void | Promise<void>;

interface MockOidcServerOptions {
  discoveryHandler?: RouteHandler;
  healthHandler?: RouteHandler;
  issuerOverride?: string;
}

function sendJson(res: ServerResponse, body: unknown, statusCode = 200): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Length": Buffer.byteLength(payload),
    "Content-Type": "application/json",
  });
  res.end(payload);
}

async function startMockOidcServer(
  options: MockOidcServerOptions = {}
): Promise<TestServer> {
  const counts = { discovery: 0, health: 0, total: 0 };
  let resolvedIssuer = "";

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    counts.total += 1;

    if (url.pathname === "/healthz") {
      counts.health += 1;
      if (options.healthHandler) {
        Promise.resolve(options.healthHandler(req, res, resolvedIssuer)).catch(
          () => {
            if (!res.headersSent) {
              res.writeHead(500);
            }
            res.end();
          }
        );
        return;
      }
      sendJson(res, { ok: true });
      return;
    }

    if (url.pathname === "/api/auth/.well-known/openid-configuration") {
      counts.discovery += 1;
      if (options.discoveryHandler) {
        Promise.resolve(
          options.discoveryHandler(req, res, resolvedIssuer)
        ).catch(() => {
          if (!res.headersSent) {
            res.writeHead(500);
          }
          res.end();
        });
        return;
      }
      sendJson(res, {
        authorization_endpoint: `${resolvedIssuer}/oauth2/authorize`,
        issuer: resolvedIssuer,
        jwks_uri: `${resolvedIssuer}/jwks`,
        token_endpoint: `${resolvedIssuer}/oauth2/token`,
        userinfo_endpoint: `${resolvedIssuer}/oauth2/userinfo`,
      });
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not Found");
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;
  resolvedIssuer = options.issuerOverride ?? `${baseUrl}/api/auth`;

  const handle: TestServer = {
    counts,
    discoveryUrl: `${baseUrl}/api/auth/.well-known/openid-configuration`,
    healthUrl: `${baseUrl}/healthz`,
    issuer: resolvedIssuer,
    stop: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };

  activeServers.push(handle);
  return handle;
}

describe("createKiraLoginResolver", () => {
  it("accepts only the two canonical Kira issuers in isAllowedKiraIssuer", () => {
    assert.equal(isAllowedKiraIssuer(ACCOUNTS_ISSUER), true);
    assert.equal(isAllowedKiraIssuer(FOLIO_ISSUER), true);
    assert.equal(
      isAllowedKiraIssuer("https://evil.example.com/api/auth"),
      false
    );
    assert.equal(isAllowedKiraIssuer("https://accounts.kira.pics"), false);
  });

  it("returns primary when healthy and caches the healthy answer until TTL expires", async () => {
    const primary = await startMockOidcServer();
    const fallback = await startMockOidcServer();
    let nowMs = 1_000_000;

    const resolver = createKiraLoginResolver({
      fallback: {
        discoveryUrl: fallback.discoveryUrl,
        issuer: fallback.issuer,
      },
      healthyTtlMs: 30_000,
      now: () => nowMs,
      primary: {
        discoveryUrl: primary.discoveryUrl,
        healthUrl: primary.healthUrl,
        issuer: primary.issuer,
      },
      unhealthyTtlMs: 10_000,
    });

    const first = await resolver.resolve();
    assert.deepEqual(first, {
      cached: false,
      checkedAt: 1_000_000,
      discoveryUrl: primary.discoveryUrl,
      issuer: primary.issuer,
      providerId: "kira",
      server: "primary",
      status: "ok",
    });
    assert.equal(primary.counts.health, 1);
    assert.equal(primary.counts.discovery, 1);
    assert.equal(fallback.counts.total, 0);

    // Within 30s TTL: returns cached result without probing again.
    nowMs += 29_999;
    const second = await resolver.resolve();
    assert.equal(second.cached, true);
    assert.equal(second.server, "primary");
    assert.equal(primary.counts.total, 2);

    // At 30s TTL: re-probes primary.
    nowMs += 1;
    const third = await resolver.resolve();
    assert.equal(third.cached, false);
    assert.equal(third.server, "primary");
    assert.equal(primary.counts.health, 2);
    assert.equal(primary.counts.discovery, 2);
  });

  it("falls back to folio on primary timeout without probing folio /healthz", async () => {
    let releaseHang: (() => void) | undefined;
    const hang = new Promise<void>((resolve) => {
      releaseHang = resolve;
    });

    const primary = await startMockOidcServer({
      healthHandler: async (_req, res) => {
        await hang;
        if (!res.writableEnded) {
          sendJson(res, { ok: true });
        }
      },
    });
    const fallback = await startMockOidcServer({
      healthHandler: (_req, res) => {
        res.writeHead(500);
        res.end("No healthz on folio");
      },
    });

    const resolver = createKiraLoginResolver({
      fallback: {
        discoveryUrl: fallback.discoveryUrl,
        issuer: fallback.issuer,
      },
      now: () => 5000,
      primary: {
        discoveryUrl: primary.discoveryUrl,
        healthUrl: primary.healthUrl,
        issuer: primary.issuer,
      },
      timeoutMs: 80,
    });

    const result = await resolver.resolve();
    releaseHang?.();

    assert.equal(result.status, "ok");
    if (result.status !== "ok" || result.server !== "fallback") {
      assert.fail(`Expected fallback result, got ${JSON.stringify(result)}`);
    }
    assert.equal(result.providerId, "kira-folio");
    assert.equal(result.discoveryUrl, fallback.discoveryUrl);
    assert.equal(result.issuer, fallback.issuer);
    assert.equal(result.primaryFailure.reason, "timeout");
    assert.equal(fallback.counts.health, 0);
    assert.equal(fallback.counts.discovery, 1);
  });

  it("times out and falls back when primary discovery stalls mid-body", async () => {
    const primary = await startMockOidcServer({
      discoveryHandler: (_req, res) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.write('{"issuer":');
        // Intentionally never end the response body.
      },
    });
    const fallback = await startMockOidcServer();

    let nowMs = 6000;
    const resolver = createKiraLoginResolver({
      fallback: {
        discoveryUrl: fallback.discoveryUrl,
        issuer: fallback.issuer,
      },
      now: () => nowMs,
      primary: {
        discoveryUrl: primary.discoveryUrl,
        healthUrl: primary.healthUrl,
        issuer: primary.issuer,
      },
      timeoutMs: 80,
      unhealthyTtlMs: 10_000,
    });

    const result = await resolver.resolve();
    assert.equal(result.status, "ok");
    if (result.status !== "ok" || result.server !== "fallback") {
      assert.fail(`Expected fallback result, got ${JSON.stringify(result)}`);
    }
    assert.equal(result.primaryFailure.reason, "timeout");
    assert.equal(result.discoveryUrl, fallback.discoveryUrl);
    assert.equal(fallback.counts.health, 0);
    assert.equal(fallback.counts.discovery, 1);

    // Ensure inFlight cleared so a subsequent probe after cache expiry runs normally.
    nowMs += 10_000;
    const second = await resolver.resolve();
    assert.equal(second.status, "ok");
    assert.equal(second.server, "fallback");
    assert.equal(second.cached, false);
    assert.equal(primary.counts.discovery, 2);
  });

  it("falls back to folio on primary 5xx", async () => {
    const primary = await startMockOidcServer({
      healthHandler: (_req, res) => {
        sendJson(res, { ok: false }, 503);
      },
    });
    const fallback = await startMockOidcServer();

    const resolver = createKiraLoginResolver({
      fallback: {
        discoveryUrl: fallback.discoveryUrl,
        issuer: fallback.issuer,
      },
      primary: {
        discoveryUrl: primary.discoveryUrl,
        healthUrl: primary.healthUrl,
        issuer: primary.issuer,
      },
    });

    const result = await resolver.resolve();
    assert.equal(result.status, "ok");
    if (result.status !== "ok" || result.server !== "fallback") {
      assert.fail(`Expected fallback result, got ${JSON.stringify(result)}`);
    }
    assert.equal(result.primaryFailure.reason, "http_5xx");
    assert.equal(result.primaryFailure.status, 503);
    assert.equal(result.discoveryUrl, fallback.discoveryUrl);
    assert.equal(fallback.counts.health, 0);
    assert.equal(fallback.counts.discovery, 1);
  });

  it("does NOT trigger fallback on primary 4xx (healthz or discovery)", async () => {
    const primaryHealth404 = await startMockOidcServer({
      healthHandler: (_req, res) => {
        res.writeHead(404);
        res.end("Not Found");
      },
    });
    const fallback1 = await startMockOidcServer();

    const resolver1 = createKiraLoginResolver({
      fallback: {
        discoveryUrl: fallback1.discoveryUrl,
        issuer: fallback1.issuer,
      },
      primary: {
        discoveryUrl: primaryHealth404.discoveryUrl,
        healthUrl: primaryHealth404.healthUrl,
        issuer: primaryHealth404.issuer,
      },
    });

    const res1 = await resolver1.resolve();
    assert.equal(res1.status, "ok");
    assert.equal(res1.server, "primary");
    assert.equal(res1.discoveryUrl, primaryHealth404.discoveryUrl);
    assert.equal(fallback1.counts.total, 0);

    const primaryDiscovery403 = await startMockOidcServer({
      discoveryHandler: (_req, res) => {
        res.writeHead(403);
        res.end("Forbidden");
      },
    });
    const fallback2 = await startMockOidcServer();

    const resolver2 = createKiraLoginResolver({
      fallback: {
        discoveryUrl: fallback2.discoveryUrl,
        issuer: fallback2.issuer,
      },
      primary: {
        discoveryUrl: primaryDiscovery403.discoveryUrl,
        healthUrl: primaryDiscovery403.healthUrl,
        issuer: primaryDiscovery403.issuer,
      },
    });

    const res2 = await resolver2.resolve();
    assert.equal(res2.status, "ok");
    assert.equal(res2.server, "primary");
    assert.equal(res2.discoveryUrl, primaryDiscovery403.discoveryUrl);
    assert.equal(fallback2.counts.total, 0);
  });

  it("falls back when primary returns wrong issuer, and rejects wrong issuer on fallback", async () => {
    const primary = await startMockOidcServer({
      discoveryHandler: (_req, res) => {
        sendJson(res, { issuer: "https://impostor.example.com/api/auth" });
      },
    });
    const fallback = await startMockOidcServer();

    const resolver = createKiraLoginResolver({
      fallback: {
        discoveryUrl: fallback.discoveryUrl,
        issuer: fallback.issuer,
      },
      primary: {
        discoveryUrl: primary.discoveryUrl,
        healthUrl: primary.healthUrl,
        issuer: primary.issuer,
      },
    });

    const result1 = await resolver.resolve();
    assert.equal(result1.status, "ok");
    if (result1.status !== "ok" || result1.server !== "fallback") {
      assert.fail(`Expected fallback result, got ${JSON.stringify(result1)}`);
    }
    assert.equal(result1.primaryFailure.reason, "wrong_issuer");

    // Primary returning the folio's issuer (cross-server mismatch) + fallback
    // returning an unknown issuer -> both unavailable.
    const primaryCrossIssuer = await startMockOidcServer({
      discoveryHandler: (_req, res) => {
        sendJson(res, { issuer: fallback.issuer });
      },
    });
    const fallbackBadIssuer = await startMockOidcServer({
      discoveryHandler: (_req, res) => {
        sendJson(res, { issuer: "https://evil.example.com/api/auth" });
      },
    });

    const resolver2 = createKiraLoginResolver({
      fallback: {
        discoveryUrl: fallbackBadIssuer.discoveryUrl,
        issuer: fallbackBadIssuer.issuer,
      },
      primary: {
        discoveryUrl: primaryCrossIssuer.discoveryUrl,
        healthUrl: primaryCrossIssuer.healthUrl,
        issuer: primaryCrossIssuer.issuer,
      },
    });

    const res2 = await resolver2.resolve();
    assert.equal(res2.status, "unavailable");
    if (res2.status !== "unavailable") {
      assert.fail(`Expected unavailable result, got ${JSON.stringify(res2)}`);
    }
    assert.equal(res2.primaryFailure.reason, "wrong_issuer");
    assert.equal(res2.fallbackFailure.reason, "wrong_issuer");
  });

  it("falls back on malformed JSON from primary discovery", async () => {
    const primary = await startMockOidcServer({
      discoveryHandler: (_req, res) => {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end("<html>bad gateway</html>");
      },
    });
    const fallback = await startMockOidcServer();

    const resolver = createKiraLoginResolver({
      fallback: {
        discoveryUrl: fallback.discoveryUrl,
        issuer: fallback.issuer,
      },
      primary: {
        discoveryUrl: primary.discoveryUrl,
        healthUrl: primary.healthUrl,
        issuer: primary.issuer,
      },
    });

    const result = await resolver.resolve();
    assert.equal(result.status, "ok");
    if (result.status !== "ok" || result.server !== "fallback") {
      assert.fail(`Expected fallback result, got ${JSON.stringify(result)}`);
    }
    assert.equal(result.primaryFailure.reason, "invalid_json");
  });

  it("recovers back to primary after the shorter unhealthy cache TTL expires", async () => {
    const state: { primaryHealthy: boolean } = { primaryHealthy: false };
    const primary = await startMockOidcServer({
      healthHandler: (_req, res) => {
        if (state.primaryHealthy) {
          sendJson(res, { ok: true });
        } else {
          sendJson(res, { ok: false }, 503);
        }
      },
    });
    const fallback = await startMockOidcServer();

    let nowMs = 2_000_000;
    const resolver = createKiraLoginResolver({
      fallback: {
        discoveryUrl: fallback.discoveryUrl,
        issuer: fallback.issuer,
      },
      healthyTtlMs: 30_000,
      now: () => nowMs,
      primary: {
        discoveryUrl: primary.discoveryUrl,
        healthUrl: primary.healthUrl,
        issuer: primary.issuer,
      },
      unhealthyTtlMs: 10_000,
    });

    // Outage -> falls back to folio
    const duringOutage = await resolver.resolve();
    assert.equal(duringOutage.status, "ok");
    assert.equal(duringOutage.server, "fallback");
    assert.equal(duringOutage.cached, false);

    // Primary recovers, but cache is still warm (9.999s < 10s unhealthy TTL)
    state.primaryHealthy = true;
    nowMs += 9999;
    const stillCached = await resolver.resolve();
    assert.equal(stillCached.status, "ok");
    assert.equal(stillCached.server, "fallback");
    assert.equal(stillCached.cached, true);
    assert.equal(primary.counts.health, 1);

    // Unhealthy cache expires at 10s (faster than the 30s healthy TTL) -> recovers to primary!
    nowMs += 1;
    const recovered = await resolver.resolve();
    assert.equal(recovered.status, "ok");
    assert.equal(recovered.server, "primary");
    assert.equal(recovered.cached, false);
    assert.equal(recovered.discoveryUrl, primary.discoveryUrl);
    assert.equal(primary.counts.health, 2);
  });

  it("returns explicit unavailable result when both servers are down", async () => {
    const primary = await startMockOidcServer({
      healthHandler: (_req, res) => {
        res.writeHead(502);
        res.end("down");
      },
    });
    const fallback = await startMockOidcServer({
      discoveryHandler: (_req, res) => {
        res.writeHead(503);
        res.end("also down");
      },
    });

    const resolver = createKiraLoginResolver({
      fallback: {
        discoveryUrl: fallback.discoveryUrl,
        issuer: fallback.issuer,
      },
      now: () => 9000,
      primary: {
        discoveryUrl: primary.discoveryUrl,
        healthUrl: primary.healthUrl,
        issuer: primary.issuer,
      },
    });

    const result = await resolver.resolve();
    assert.equal(result.status, "unavailable");
    assert.equal(result.server, null);
    assert.equal(result.providerId, null);
    assert.equal(result.discoveryUrl, null);
    assert.equal(result.issuer, null);
    if (result.status !== "unavailable") {
      assert.fail(`Expected unavailable result, got ${JSON.stringify(result)}`);
    }
    assert.equal(result.primaryFailure.reason, "http_5xx");
    assert.equal(result.primaryFailure.status, 502);
    assert.equal(result.fallbackFailure.reason, "http_5xx");
    assert.equal(result.fallbackFailure.status, 503);
  });

  it("falls back to folio on primary network error (unreachable port)", async () => {
    const deadPrimary = await startMockOidcServer();
    await deadPrimary.stop();
    const fallback = await startMockOidcServer();

    const resolver = createKiraLoginResolver({
      fallback: {
        discoveryUrl: fallback.discoveryUrl,
        issuer: fallback.issuer,
      },
      primary: {
        discoveryUrl: deadPrimary.discoveryUrl,
        healthUrl: deadPrimary.healthUrl,
        issuer: deadPrimary.issuer,
      },
    });

    const result = await resolver.resolve();
    assert.equal(result.status, "ok");
    if (result.status !== "ok" || result.server !== "fallback") {
      assert.fail(`Expected fallback result, got ${JSON.stringify(result)}`);
    }
    assert.equal(result.primaryFailure.reason, "network_error");
    assert.equal(result.discoveryUrl, fallback.discoveryUrl);
  });

  it("shares a single probe across concurrent callers", async () => {
    let releaseProbe: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      releaseProbe = resolve;
    });

    const primary = await startMockOidcServer({
      healthHandler: async (_req, res) => {
        await gate;
        sendJson(res, { ok: true });
      },
    });
    const fallback = await startMockOidcServer();

    const resolver = createKiraLoginResolver({
      fallback: {
        discoveryUrl: fallback.discoveryUrl,
        issuer: fallback.issuer,
      },
      now: () => 12_345,
      primary: {
        discoveryUrl: primary.discoveryUrl,
        healthUrl: primary.healthUrl,
        issuer: primary.issuer,
      },
    });

    const pending = Promise.all([
      resolver.resolve(),
      resolver.resolve(),
      resolver.resolve(),
      resolver.resolve(),
      resolver.resolve(),
    ]);

    releaseProbe?.();
    const results = await pending;

    assert.equal(primary.counts.health, 1);
    assert.equal(primary.counts.discovery, 1);
    assert.equal(fallback.counts.total, 0);
    for (const result of results) {
      assert.equal(result.status, "ok");
      assert.equal(result.server, "primary");
      assert.equal(result.discoveryUrl, primary.discoveryUrl);
    }
  });
});
