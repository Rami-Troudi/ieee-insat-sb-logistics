import { createHmac, timingSafeEqual } from "node:crypto";
import type { Env } from "./env";

/** Compares in constant time, so the answer's speed says nothing about how much was right. */
export function safeEqual(left: string, right: string) {
  const [a, b] = [left, right].map((value) => createHmac("sha256", "compare").update(value));
  return timingSafeEqual(a.digest(), b.digest());
}

function configuredOrigins(env: Env): string[] {
  return [env.APP_ORIGIN, env.VERCEL_URL, env.VERCEL_PROJECT_PRODUCTION_URL]
    .filter((value): value is string => Boolean(value))
    .map((value) => {
      const url = new URL(value.includes("://") ? value : `https://${value}`);
      if (url.pathname !== "/" || url.search || url.hash || url.username || url.password)
        throw new Error("Configured URLs must be origins without paths or credentials.");
      if (
        url.protocol !== "https:" &&
        !(env.ENVIRONMENT !== "production" && ["localhost", "127.0.0.1"].includes(url.hostname))
      )
        throw new Error("Configured origins must use HTTPS.");
      return url.origin;
    });
}

export function isAllowedOrigin(origin: string, env: Env, requestUrl: string): boolean {
  try {
    const url = new URL(origin);
    if (url.origin !== origin) return false;
    const allowed = configuredOrigins(env);
    if (allowed.includes(origin)) return true;
    const request = new URL(requestUrl);
    const local = (value: URL) => ["localhost", "127.0.0.1"].includes(value.hostname);
    return (
      ["development", "test"].includes(env.ENVIRONMENT) &&
      local(url) &&
      local(request) &&
      url.protocol === request.protocol &&
      [request.port, "5173", "5174", "5175", "5188", "8787"].includes(url.port)
    );
  } catch {
    return false;
  }
}

/** The address of this site, for links and labels. Never taken from the request in production. */
export function siteOrigin(env: Env, requestUrl: string) {
  const request = new URL(requestUrl);
  const allowed = configuredOrigins(env);
  const local =
    ["development", "test"].includes(env.ENVIRONMENT) &&
    ["localhost", "127.0.0.1"].includes(request.hostname);
  if (!local && !allowed.includes(request.origin)) throw new Error("Untrusted deployment origin.");
  return env.APP_ORIGIN ? new URL(env.APP_ORIGIN).origin : request.origin;
}

export const makeCookieSignature = (value: string, secret: string) =>
  createHmac("sha256", secret).update(value).digest("base64");

export const signCookieValue = (value: string, secret: string) =>
  encodeURIComponent(`${value}.${makeCookieSignature(value, secret)}`);

export function verifyCookieValue(rawValue: string, secret: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawValue);
  } catch {
    return null;
  }
  const dot = decoded.lastIndexOf(".");
  const value = decoded.slice(0, Math.max(0, dot));
  return value && safeEqual(decoded.slice(dot + 1), makeCookieSignature(value, secret))
    ? value
    : null;
}
