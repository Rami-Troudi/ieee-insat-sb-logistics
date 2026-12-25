import { createClient, type Client, type InStatement, type TransactionMode } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema";

export { schema };

export function createDatabase(client: Client) {
  return drizzle({ client, schema: schema.schema });
}

export type AppDatabase = ReturnType<typeof createDatabase>;

/**
 * A database file accepts one writer at a time and refuses a second one at once. Requests that
 * write at the same moment therefore wait for each other here, in order, instead of failing.
 */
export function queueWrites(client: Client): Client {
  let last = Promise.resolve();
  const turn = async () => {
    let release = () => {};
    const previous = last;
    last = new Promise((resolve) => (release = resolve));
    await previous;
    return release;
  };
  const execute = client.execute.bind(client) as (
    statement: InStatement,
    args?: unknown
  ) => ReturnType<Client["execute"]>;
  const transaction = client.transaction.bind(client);

  client.execute = (async (statement: InStatement, args?: unknown) => {
    const sql = typeof statement === "string" ? statement : statement.sql;
    if (/^\s*(select|pragma)\b/i.test(sql)) return execute(statement, args);
    const release = await turn();
    try {
      return await execute(statement, args);
    } finally {
      release();
    }
  }) as Client["execute"];

  client.transaction = (async (mode: TransactionMode = "write") => {
    if (mode === "read") return transaction(mode);
    const release = await turn();
    try {
      const opened = await transaction(mode);
      // Every way a transaction can end gives the turn back, so none can block the others for good.
      const close = opened.close.bind(opened);
      const commit = opened.commit.bind(opened);
      const rollback = opened.rollback.bind(opened);
      opened.close = () => {
        close();
        release();
      };
      opened.commit = async () => {
        await commit();
        release();
      };
      opened.rollback = async () => {
        await rollback();
        release();
      };
      return opened;
    } catch (error) {
      release();
      throw error;
    }
  }) as Client["transaction"];
  return client;
}

export function createLibSqlClient(url: string, authToken?: string) {
  // The timeout covers other programs using the same file, such as the backup.
  const client = createClient({ url, authToken, timeout: 5000 });
  return url.startsWith("file:") ? queueWrites(client) : client;
}
