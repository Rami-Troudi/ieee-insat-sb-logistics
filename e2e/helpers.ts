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

/** Chooses a time in the date picker, for example "2031-03-03T09:00". */
export async function chooseDate(page: Page, label: string, value: string) {
  const [date, time] = value.split("T");
  const [hour, minute] = time.split(":");
  const day = new Date(`${date}T12:00:00Z`);
  const english = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(day);
  const month = english({ month: "long", year: "numeric" });
  await page.getByRole("button", { name: new RegExp(`^${label} `) }).click();
  const picker = page.getByRole("dialog", { name: label, exact: true });
  for (let months = 0; months < 120; months++) {
    if (await picker.getByRole("grid", { name: month, exact: true }).isVisible()) break;
    await picker.getByRole("button", { name: "Next month" }).click();
  }
  await picker
    .getByRole("button", {
      name: `${english({ weekday: "long" })} ${day.getUTCDate()} ${month}`,
      exact: true,
    })
    .click();
  for (const [group, choice] of [
    ["Hour", hour],
    ["Minutes", minute],
  ])
    await picker
      .getByRole("radiogroup", { name: group })
      .getByRole("radio", { name: choice, exact: true })
      .check();
  await picker.getByRole("button", { name: "Done" }).click();
  await expect(picker).toBeHidden();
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
