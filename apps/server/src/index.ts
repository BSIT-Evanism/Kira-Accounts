import { initLogger } from "evlog";
import { createServerApp } from "./app";
import { ENV } from "./env.server";

initLogger({
  env: { service: "accounts-kira-server" },
});

const { app } = createServerApp(ENV);

export default app;

const port = Number(ENV.PORT ?? 3002);
const host = process.env.HOST ?? "127.0.0.1";

app.listen({ hostname: host, port }, () => {
  console.log(`accounts-kira server running on http://${host}:${port}`);
});
