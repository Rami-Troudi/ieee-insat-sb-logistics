import type { AppContext } from "./validation";
import type { Context } from "hono";
import type { Env } from "./env";
import { isAllowedOrigin } from "./auth";

export class DomainError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export function jsonError(c: Context, status: number, code: string, message: string) {
  return c.json({ error: { code, message } }, status as 400);
}

export async function sameOrigin(c: Context<AppContext>, next: () => Promise<void>) {
  if (["GET", "HEAD", "OPTIONS"].includes(c.req.method)) return next();
  const origin = c.req.header("Origin");
  if (!origin || !isAllowedOrigin(origin, c.env, c.req.url)) {
    return jsonError(c, 403, "FORBIDDEN", "Request origin is not allowed.");
  }
  await next();
}

/** The server that receives the connection writes this header, replacing whatever was sent. */
export const CLIENT_IP_HEADER = "x-sb-client-ip";

/** One home or phone gets a whole /64 of IPv6 addresses, so they count as one visitor. */
export function networkOf(address: string) {
  const ip = address
    .trim()
    .toLowerCase()
    .replace(/^::ffff:(?=\d+\.)/, "");
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const groups =
    tail === undefined
      ? start
      : [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill("0"), ...end];
  return groups.slice(0, 4).join(":") + "::/64";
}

export function clientIp(c: Context<AppContext>) {
  const local = ["development", "test"].includes(c.env.ENVIRONMENT);
  // Anyone can write x-forwarded-for, so it is only read on a developer's own computer.
  const address =
    c.req.header(CLIENT_IP_HEADER) ??
    (local ? c.req.header("x-forwarded-for")?.split(",", 1)[0] : undefined);
  return address ? networkOf(address) : "unknown";
}

/**
 * For sign-in and other rare, sensitive actions. Counted in the database, so the limit holds
 * across restarts and across several servers.
 */
export async function isRateLimited(env: Env, key: string, max: number, windowMs = 60_000) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const keyHash = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  const timestamp = Date.now();
  const result = await env.CLIENT.execute({
    sql: `INSERT INTO rate_limit_buckets(key_hash,window_start,count) VALUES(?,?,1)
      ON CONFLICT(key_hash) DO UPDATE SET
        window_start=CASE WHEN rate_limit_buckets.window_start + ? <= excluded.window_start THEN excluded.window_start ELSE rate_limit_buckets.window_start END,
        count=CASE WHEN rate_limit_buckets.window_start + ? <= excluded.window_start THEN 1 ELSE rate_limit_buckets.count + 1 END
      RETURNING count`,
    args: [keyHash, timestamp, windowMs, windowMs],
  });
  return Number(result.rows[0]?.count ?? max + 1) > max;
}

/**
 * For every request. Counted in memory: a flood is turned away without touching the database, and
 * normal pages do not pay for a write each time.
 */
export function createFloodGuard(windowMs = 60_000, maxVisitors = 20_000) {
  const visitors = new Map<string, { since: number; count: number }>();
  return (visitor: string, max: number, now = Date.now()) => {
    let entry = visitors.get(visitor);
    if (!entry || now - entry.since >= windowMs) {
      if (visitors.size >= maxVisitors)
        for (const [key, { since }] of visitors) if (now - since >= windowMs) visitors.delete(key);
      if (visitors.size >= maxVisitors) visitors.clear();
      entry = { since: now, count: 0 };
      visitors.set(visitor, entry);
    }
    return ++entry.count > max;
  };
}
