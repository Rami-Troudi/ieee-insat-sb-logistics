import type { Client } from "@libsql/client";
import { copyFile, mkdtemp, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createLibSqlClient } from "../worker/database";

const directory = new URL("../../drizzle/", import.meta.url);

/** Applies every migration in order, so new ones are tested without editing each test file. */
export async function applyMigrations(client: Client) {
  for (const name of (await readdir(directory)).filter((file) => file.endsWith(".sql")).sort())
    await client.executeMultiple(await readFile(new URL(name, directory), "utf8"));
}

const fileUrl = (file: string) => `file:${file.replaceAll("\\", "/")}`;
let template: Promise<string> | undefined;
let copies = 0;

/** Removed after the whole run, see temporary-folder.ts. */
export const temporaryFolder = () => mkdtemp(path.join(process.env.SB_TEST_FOLDER!, "part-"));

async function createTemplate() {
  const file = path.join(await temporaryFolder(), "template.db");
  const client = createLibSqlClient(fileUrl(file));
  await applyMigrations(client);
  client.close();
  return file;
}

/**
 * An empty, migrated database in a real file, opened exactly as the server opens it. A database in
 * memory has a single connection, so it cannot show what happens when requests overlap.
 */
export async function openTestDatabase() {
  const file = path.join(path.dirname(await (template ??= createTemplate())), `${++copies}.db`);
  await copyFile(await template, file);
  return createLibSqlClient(fileUrl(file));
}
