import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { compress } from "hono/compress";
import site from "../../vercel.json";
import { app } from "./index";
import { repeatBackups, repeatMaintenance } from "./maintenance";
import { createRuntimeEnv } from "./runtime-env";
import { CLIENT_IP_HEADER } from "./security";

/**
 * The whole platform in one process, for a server of our own: the pages, the API, the job that runs
 * every minute and the daily backup. Vercel uses serverless.ts instead.
 */
const env = await createRuntimeEnv();
if (!env.APP_ORIGIN) throw new Error("APP_ORIGIN must be set to the address of the site.");
const origin = new URL(env.APP_ORIGIN).origin;
const ownDatabase = process.env.TURSO_DATABASE_URL!.startsWith("file:");
// Set only when a proxy such as Caddy stands in front, and nobody can reach this port around it.
const behindProxy = process.env.TRUST_PROXY === "true";

// Readers no longer wait for a writer.
if (ownDatabase) await env.CLIENT.execute("PRAGMA journal_mode = WAL");

const server = new Hono();

server.use("/api/*", compress());
server.all("/api/*", (c) => {
  const headers = new Headers(c.req.raw.headers);
  // The proxy adds the address it saw at the end. Anything before it was written by the visitor.
  const forwarded = behindProxy ? c.req.header("x-forwarded-for")?.split(",").pop() : undefined;
  headers.set(CLIENT_IP_HEADER, forwarded?.trim() || getConnInfo(c).remote.address || "unknown");
  // The address of the site comes from our settings, never from the visitor's Host header.
  const { pathname, search } = new URL(c.req.url);
  const url = new URL(origin);
  url.pathname = pathname;
  url.search = search;
  const init: RequestInit = { method: c.req.method, headers };
  if (c.req.raw.body) Object.assign(init, { body: c.req.raw.body, duplex: "half" });
  return app.fetch(new Request(url, init), env);
});

// The pages get exactly the headers Vercel would send, from the same file.
const headerRules = site.headers.map(({ source, headers }) => ({
  matches: new RegExp(`^${source}$`),
  headers,
}));
server.use("*", async (c, next) => {
  await next();
  for (const rule of headerRules)
    if (rule.matches.test(c.req.path))
      for (const { key, value } of rule.headers) c.res.headers.set(key, value);
  if (!c.res.ok) c.res.headers.set("Cache-Control", "no-store");
});
const files = serveStatic({ root: "./dist", precompressed: true });
server.get("*", files);
// A file that no longer exists is an error. Every other address is a page of the app.
server.get("/build/*", (c) => c.text("Not found", 404));
server.get("*", serveStatic({ root: "./dist", path: "index.html", precompressed: true }));

const port = Number(process.env.PORT ?? 8080);
const http = serve(
  {
    fetch: server.fetch,
    hostname: process.env.HOST ?? "127.0.0.1",
    port,
    // Slow or endless requests are cut off, so they cannot hold every connection.
    serverOptions: { requestTimeout: 30_000, headersTimeout: 10_000, maxHeaderSize: 16_384 },
  },
  () => console.log(`IEEE INSAT SB Logistics is running on port ${port} for ${origin}`)
);

const stopJobs = [
  repeatMaintenance(env),
  ...(ownDatabase && process.env.BACKUP_DIR ? [repeatBackups(env, process.env.BACKUP_DIR)] : []),
];
const shutdown = () => {
  stopJobs.forEach((stop) => stop());
  // Requests in progress finish first.
  http.close(() => {
    env.CLIENT.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
