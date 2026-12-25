import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * One folder for the databases of a whole run. It is removed at the very end, because Windows keeps
 * a database file locked until the process that opened it has finished.
 */
export default async function setup() {
  const folder = await mkdtemp(path.join(tmpdir(), "sb-logistics-test-"));
  process.env.SB_TEST_FOLDER = folder;
  return () => rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(() => undefined);
}
