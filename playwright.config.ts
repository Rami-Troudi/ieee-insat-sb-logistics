import { defineConfig, devices } from "@playwright/test";
import {
  API_COMMAND,
  API_PORT,
  DATABASE_URL,
  ORIGIN,
  OUTPUT_DIR,
  SECRET,
  WEB_PORT,
} from "./e2e/environment";

const API_ENV = {
  TURSO_DATABASE_URL: DATABASE_URL,
  BETTER_AUTH_SECRET: SECRET,
  APP_ORIGIN: ORIGIN,
  NODE_ENV: "test",
  CRON_SECRET: "e2e-maintenance-secret",
  BREVO_API_KEY: "",
  BREVO_SENDER_EMAIL: "",
};

export default defineConfig({
  testDir: "./e2e",
  outputDir: OUTPUT_DIR,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: ORIGIN,
    trace: "on-first-retry",
    serviceWorkers: "block",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  // E2E_BUILT=1 tests the finished build on the production server, with its real security headers.
  // Run `npm run build:server` first.
  webServer: process.env.E2E_BUILT
    ? {
        command: "node scripts/e2e-setup.mjs && node dist-server/server.mjs",
        url: `${ORIGIN}/api/health`,
        reuseExistingServer: false,
        env: { ...API_ENV, PORT: String(WEB_PORT), TRUST_PROXY: "true" },
      }
    : [
        {
          command: `node scripts/e2e-setup.mjs && ${API_COMMAND}`,
          url: `http://127.0.0.1:${API_PORT}/api/health`,
          reuseExistingServer: false,
          timeout: 120 * 1000,
          env: { ...API_ENV, API_PORT: String(API_PORT) },
        },
        {
          command: `npm run dev -- --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
          url: ORIGIN,
          reuseExistingServer: false,
          timeout: 120 * 1000,
          env: { API_PORT: String(API_PORT) },
        },
      ],
});
