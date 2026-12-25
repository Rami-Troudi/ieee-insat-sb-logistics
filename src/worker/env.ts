import type { Client } from "@libsql/client";
import type { AppDatabase } from "./database";

export type UserRole = "USER" | "BOARD" | "SUPERADMIN";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export type RuntimeEnvironment = "development" | "test" | "preview" | "production";

export interface Env {
  DB: AppDatabase;
  CLIENT: Client;
  APP_ORIGIN?: string;
  ENVIRONMENT: RuntimeEnvironment;
  BETTER_AUTH_SECRET: string;
  BREVO_API_KEY?: string;
  BREVO_SENDER_EMAIL?: string;
  BREVO_SENDER_NAME?: string;
  CRON_SECRET?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VERCEL_URL?: string;
  VERCEL_PROJECT_PRODUCTION_URL?: string;
  API_RATE_LIMIT_PER_MINUTE: number;
  AUTH_RATE_LIMIT_PER_MINUTE: number;
  /** Set only while email is down: staff then sign in with the password alone. */
  STAFF_CODE_OFF?: boolean;
  /** How long stock may be read from memory. Nothing is remembered when it is not set. */
  STOCK_CACHE_MS?: number;
}
