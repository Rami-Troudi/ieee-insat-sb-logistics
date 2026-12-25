import { expect, type Page } from "@playwright/test";
import { createClient } from "@libsql/client";
import { createHmac } from "node:crypto";
import { DATABASE_URL, ORIGIN, SECRET } from "./environment";

export const CODE = "123456";

export async function update(sql: string, args: Array<string | number> = []) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const client = createClient({ url: DATABASE_URL });
    try {
      await client.execute({ sql, args });
      return;
    } catch (e: unknown) {
      if (attempt < 9 && String((e as Error)?.message ?? "").includes("SQLITE_BUSY")) {
        await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
        continue;
      }
      throw e;
    } finally {
      client.close();
    }
  }
}

/** Codes are stored hashed, so tests replace the random one with a known one. */
export async function setKnownCode(email: string, purpose = "borrower") {
  const hash = createHmac("sha256", SECRET)
    .update(`${purpose}-code:${email}:${CODE}`)
    .digest("base64");
  await update("UPDATE verification SET value=? WHERE identifier=?", [
    JSON.stringify({ hash, attempts: 0 }),
    `${purpose}-code:${email}`,
  ]);
}

export async function signup(page: Page, name: string) {
  const email = name.replaceAll(" ", "-").toLowerCase() + "@example.test";
  const send = (extra: object) =>
    page.request.post("/api/v1/auth/borrower", {
      headers: { Origin: ORIGIN, "X-Forwarded-For": email },
      data: { name, email, phone: "+216 12345678", membership: "IEEE", ...extra },
    });
  expect((await send({})).ok()).toBeTruthy();
  await setKnownCode(email);
  expect((await send({ code: CODE })).ok()).toBeTruthy();
  return (await page.context().cookies()).find(
    (cookie) => cookie.name === "better-auth.session_token"
  )!;
}
