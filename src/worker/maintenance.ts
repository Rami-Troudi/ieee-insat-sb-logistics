import { mkdir, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { runReservationMaintenance } from "./domain";
import type { Env } from "./env";

/** Runs a job now and then every so often, never twice at the same time. Returns how to stop it. */
function repeat(name: string, everyMs: number, job: () => Promise<unknown>) {
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      await job();
    } catch (error) {
      console.error(name, error instanceof Error ? error.message : "unknown error");
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void run(), everyMs);
  timer.unref();
  void run();
  return () => clearInterval(timer);
}

/** Reminders, late notices, emails and phone notifications: once a minute. */
export const repeatMaintenance = (env: Promise<Env> | Env) =>
  repeat("reservation_maintenance_failed", 60_000, async () =>
    runReservationMaintenance(await env)
  );

const BACKUP = /^reservations-\d{4}-\d{2}-\d{2}\.db$/;

/** One consistent copy per day. The oldest ones are removed. */
export async function backUpDatabase(env: Env, directory: string, keep = 14, now = new Date()) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const name = `reservations-${now.toISOString().slice(0, 10)}.db`;
  const existing = (await readdir(directory)).filter((file) => BACKUP.test(file));
  if (existing.includes(name)) return null;
  const file = path.join(directory, name);
  const unfinished = `${file}.part`;
  await rm(unfinished, { force: true });
  await env.CLIENT.execute({ sql: "VACUUM INTO ?", args: [unfinished] });
  await rename(unfinished, file);
  const old = [...existing, name].sort().slice(0, -keep);
  await Promise.all(old.map((item) => rm(path.join(directory, item), { force: true })));
  return file;
}

export const repeatBackups = (env: Env, directory: string) =>
  repeat("database_backup_failed", 60 * 60_000, () => backUpDatabase(env, directory));
