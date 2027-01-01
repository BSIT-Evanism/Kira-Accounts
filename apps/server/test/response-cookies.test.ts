import { expect, test } from "bun:test";
import { createServer } from "node:net";
import { cors } from "@elysiajs/cors";
import { node } from "@elysiajs/node";
import { Elysia } from "elysia";
import { keepEveryCookie } from "../src/response-cookies";

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

// Calling the handler directly hides the loss; only a real response shows it.
test("a sign-in that also clears a cookie keeps its session over HTTP", async () => {
  const port = await freePort();
  const app = new Elysia({ adapter: node() })
    .use(cors({ credentials: true, origin: true }))
    .get("/signed-in", ({ set }) => {
      const headers = new Headers({ location: "/" });
      headers.append("set-cookie", "session=abc; Path=/; HttpOnly");
      headers.append("set-cookie", "invite=; Path=/; Max-Age=0");
      return keepEveryCookie(new Response(null, { headers, status: 302 }), set);
    });

  let stopServer: (() => void | Promise<void>) | undefined;
  await new Promise<void>((resolve) => {
    app.listen({ hostname: "127.0.0.1", port }, (server) => {
      stopServer = () => server.stop();
      resolve();
    });
  });

  try {
    const response = await fetch(`http://127.0.0.1:${port}/signed-in`, {
      headers: { origin: "http://kira.test" },
      redirect: "manual",
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/");
    expect(response.headers.get("access-control-allow-origin")).toBeTruthy();
    expect(response.headers.getSetCookie()).toEqual([
      "session=abc; Path=/; HttpOnly",
      "invite=; Path=/; Max-Age=0",
    ]);
  } finally {
    await stopServer?.();
  }
});
