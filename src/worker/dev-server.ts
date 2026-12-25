import { serve } from "@hono/node-server";
import { app } from "./index";
import { createRuntimeEnv } from "./runtime-env";
import { repeatMaintenance } from "./maintenance";

// The only place that turns the relaxed local settings on. It listens on this computer only.
process.env.NODE_ENV ??= "development";
const environment = createRuntimeEnv();
const server = serve({
  fetch: (request) => environment.then((env) => app.fetch(request, env)),
  hostname: "127.0.0.1",
  port: Number(process.env.API_PORT ?? 8787),
});

server.on("listening", () => {
  console.log(`IEEE INSAT SB API listening on http://127.0.0.1:${process.env.API_PORT ?? 8787}`);
});

const stopMaintenance = process.env.NODE_ENV === "test" ? () => {} : repeatMaintenance(environment);
const shutdown = () => {
  stopMaintenance();
  server.close();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
