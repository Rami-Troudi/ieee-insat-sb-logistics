import { resolve } from "node:path";

/**
 * E2E_SLOT (1-9) gives a run its own ports, database and output folder, so spec files can run
 * side by side, e.g. `E2E_SLOT=1 npx playwright test reservations`.
 */
const slot = process.env.E2E_SLOT ?? "";
if (!/^[1-9]?$/.test(slot)) throw new Error("E2E_SLOT must be a digit from 1 to 9.");
const suffix = slot && `-${slot}`;

export const SLOT = slot;
export const WEB_PORT = 5188 + Number(slot) * 10;
export const API_PORT = 8789 + Number(slot) * 10;
export const ORIGIN = `http://127.0.0.1:${WEB_PORT}`;
export const DATABASE_URL = "file:" + resolve(`.local/e2e${suffix}.db`);
export const SESSIONS_PATH = resolve(`.local/e2e${suffix}-sessions.json`);
export const OUTPUT_DIR = `test-results${slot && `/slot${suffix}`}`;
export const API_COMMAND = slot
  ? `npx esbuild src/worker/dev-server.ts --bundle --platform=node --target=node22 --format=esm --packages=external --outfile=.local/e2e${suffix}-server.mjs && node .local/e2e${suffix}-server.mjs`
  : "npm run dev:api";
export const SECRET = "e2e-reservations-secret-at-least-thirty-two-characters";
