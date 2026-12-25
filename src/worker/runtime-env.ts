import type { Client } from "@libsql/client";
import type { AppDatabase } from "./database";
import { createDatabase, createLibSqlClient } from "./database";
import type { Env, RuntimeEnvironment } from "./env";

let cachedUrl: string | undefined;
let cachedToken: string | undefined;
let cachedClient: Client | undefined;
let cachedDatabase: AppDatabase | undefined;

function database(url: string, authToken?: string) {
  if (!cachedClient || cachedUrl !== url || cachedToken !== authToken) {
    cachedClient?.close();
    cachedUrl = url;
    cachedToken = authToken;
    cachedClient = createLibSqlClient(url, authToken);
    cachedDatabase = createDatabase(cachedClient);
  }
  return { CLIENT: cachedClient!, DB: cachedDatabase! };
}

/** Development relaxes several protections, so it has to be asked for by name. */
function environmentOf(source: NodeJS.ProcessEnv): RuntimeEnvironment {
  const deployed = source.VERCEL_ENV;
  if (deployed === "production" || deployed === "preview") return deployed;
  if (source.NODE_ENV === "test") return "test";
  return source.NODE_ENV === "development" || deployed === "development"
    ? "development"
    : "production";
}

/** Settings that would leave a public site open are refused at start, not discovered later. */
function assertSafe(source: NodeJS.ProcessEnv, secret: string) {
  const problems = [
    (/replace-with|changeme|example|secret-secret/i.test(secret) || new Set(secret).size < 12) &&
      "BETTER_AUTH_SECRET is not random. Create one with: openssl rand -base64 48",
    source.CRON_SECRET &&
      source.CRON_SECRET.length < 32 &&
      "CRON_SECRET must have at least 32 characters.",
    source.CRON_SECRET === secret && "CRON_SECRET and BETTER_AUTH_SECRET must differ.",
  ].filter(Boolean);
  if (problems.length) throw new Error(problems.join(" "));
}

export async function createRuntimeEnv(source: NodeJS.ProcessEnv = process.env): Promise<Env> {
  const url = source.TURSO_DATABASE_URL;
  const authToken = source.TURSO_AUTH_TOKEN;
  const secret = source.BETTER_AUTH_SECRET;
  const remoteDatabase = Boolean(url && !url.startsWith("file:"));
  if (!url || !secret || secret.length < 32 || (remoteDatabase && !authToken)) {
    throw new Error(
      "Set TURSO_DATABASE_URL, BETTER_AUTH_SECRET (32+ characters), and a remote TURSO_AUTH_TOKEN."
    );
  }
  if (/ieee[-_]?ras[-_]?insat/i.test(url))
    throw new Error("The reservation app refuses to connect to the RAS database.");

  const environment = environmentOf(source);
  if (environment === "production" || environment === "preview") assertSafe(source, secret);

  let origin = source.APP_ORIGIN;
  if (environment === "production" && !origin) {
    const host = source.VERCEL_PROJECT_PRODUCTION_URL ?? source.VERCEL_URL;
    if (!host)
      throw new Error("APP_ORIGIN must be set to the separate IEEE INSAT SB application origin.");
    origin = `https://${host}`;
  }

  return {
    ...database(url, authToken),
    APP_ORIGIN: origin,
    ENVIRONMENT: environment,
    BETTER_AUTH_SECRET: secret,
    BREVO_API_KEY: source.BREVO_API_KEY,
    BREVO_SENDER_EMAIL: source.BREVO_SENDER_EMAIL,
    BREVO_SENDER_NAME: source.BREVO_SENDER_NAME,
    CRON_SECRET: source.CRON_SECRET,
    VAPID_PUBLIC_KEY: source.VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY: source.VAPID_PRIVATE_KEY,
    VERCEL_URL: source.VERCEL_URL,
    VERCEL_PROJECT_PRODUCTION_URL: source.VERCEL_PROJECT_PRODUCTION_URL,
    API_RATE_LIMIT_PER_MINUTE: 3000,
    AUTH_RATE_LIMIT_PER_MINUTE: 10,
    STAFF_CODE_OFF: source.STAFF_SIGN_IN_CODE === "off",
    // Tests change the database behind the server's back, so nothing is remembered there.
    STOCK_CACHE_MS: environment === "test" ? 0 : 5000,
  };
}
