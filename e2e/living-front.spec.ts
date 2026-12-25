import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";
import { DATABASE_URL, ORIGIN, SESSIONS_PATH } from "./environment";
import { CODE, setKnownCode, signup } from "./helpers";

const sessions = JSON.parse(readFileSync(SESSIONS_PATH, "utf8"));
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function sql(statement: string, args: Array<string | number> = []) {
  const client = createClient({ url: DATABASE_URL });
  try {
    return (await client.execute({ sql: statement, args })).rows;
  } finally {
    client.close();
  }
}

/** A fingerprint of what the sky shows right now. */
const skyNow = (page: Page) =>
  page.evaluate(() => {
    const sky = document.querySelector<HTMLCanvasElement>("canvas[data-sky]")!;
    if (!sky.clientWidth) return "hidden";
    const { data } = sky.getContext("2d")!.getImageData(0, 0, sky.width, sky.height);
    let lit = 0;
    let sum = 0;
    for (let i = 3; i < data.length; i += 4)
      if (data[i]) {
        lit++;
        sum = (sum * 31 + data[i] * i) % 1_000_000_007;
      }
    return lit ? `lit ${sum}` : "empty";
  });

test("the stars change by night, rest for reduced motion, and are gone by day", async ({
  page,
}) => {
  await page.goto("/app/equipment");
  await expect.poll(() => skyNow(page)).toContain("lit");
  const first = await skyNow(page);
  await expect.poll(() => skyNow(page)).not.toBe(first);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(300);
  const still = await skyNow(page);
  await page.waitForTimeout(500);
  expect(still).toContain("lit");
  expect(await skyNow(page)).toBe(still);

  await page.getByRole("button", { name: "Switch to light theme" }).click();
  expect(await skyNow(page)).toBe("hidden");
});

test("anyone can create a borrower account, and only a borrower account", async ({ page }) => {
  const email = "new-account@example.test";
  await page.goto("/app/equipment");
  await page.getByRole("main").getByRole("button", { name: "Create an account" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await expect(dialog.getByText(/Board accounts are created by the administrator/)).toBeVisible();
  await dialog.getByLabel("Full name").fill("Nour Account");
  await dialog.getByLabel("Email address").fill(email);
  await dialog.getByLabel("Phone number").fill("12 34");
  await dialog.getByRole("button", { name: "Send me a code" }).click();
  await expect(dialog.getByRole("alert")).toContainText("at least 8 digits");
  await dialog.getByLabel("Phone number").fill("98 765 432");
  await dialog.getByRole("button", { name: "Not a member" }).click();
  await dialog.getByRole("button", { name: "Send me a code" }).click();
  await expect(dialog.getByText(/We sent a 6-digit code/)).toBeVisible();
  await setKnownCode(email);
  await dialog.getByLabel("Sign-in code").fill(CODE);
  await expect(page.getByText("Welcome, Nour Account! Your account is ready.")).toBeVisible();
  await expect(dialog).not.toBeVisible();
  expect(await sql("SELECT role,membership,phone FROM user WHERE email=?", [email])).toMatchObject([
    { role: "USER", membership: "EXTERNAL", phone: "98 765 432" },
  ]);
  expect((await page.request.get("/api/v1/board/dashboard")).status()).toBe(403);

  // The Board's side offers no way to create an account.
  await page.context().clearCookies();
  await page.goto("/board");
  await expect(dialog.getByRole("heading", { name: "Board Staff Sign In" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /create/i })).toHaveCount(0);
});

test("signing in opens the page that asked for it, without a reload", async ({ page }) => {
  await signup(page, "Returning Borrower");
  await page.context().clearCookies();
  await page.goto("/app/reservations");
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Sign in to view your reservations" })
  ).toBeVisible();
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  await dialog.getByLabel("Email address").fill("returning-borrower@example.test");
  await dialog.getByRole("button", { name: "Send me a code" }).click();
  await expect(dialog.getByText(/We sent a 6-digit code/)).toBeVisible();
  await setKnownCode("returning-borrower@example.test");
  await dialog.getByLabel("Sign-in code").fill(CODE);
  await expect(page.getByRole("heading", { name: "My Reservations" })).toBeVisible();
  await expect(page.getByText("Welcome back, Returning Borrower.")).toBeVisible();
  expect(await page.evaluate(() => "sameDocument" in window)).toBe(true);
});

test("the Board's answer appears on the borrower's open page by itself", async ({
  page,
  playwright,
}) => {
  await signup(page, "Live Borrower");
  const [item] = await sql("SELECT id FROM equipment_items WHERE active=1 LIMIT 1");
  const at = (days: number) => new Date(Date.UTC(2032, 4, days, 9)).toISOString();
  const created = await page.request.post("/api/v1/reservations", {
    headers: { Origin: ORIGIN },
    data: {
      pickupAt: at(3),
      returnAt: at(4),
      items: [{ equipmentItemId: String(item.id), quantity: 1 }],
    },
  });
  expect(created.status()).toBe(201);
  const { id } = await created.json();

  await page.clock.install();
  const pulse = page.waitForResponse("**/api/v1/pulse");
  await page.goto(`/app/reservations?created=${id}`);
  const card = page.getByRole("article");
  await expect(card).toHaveClass(/arrived/);
  await expect(card.getByText(/Pickup in \d+ days/)).toBeVisible();
  await expect(card.getByText(/Waiting for the Board/)).toBeVisible();
  await pulse;

  const board = await playwright.request.newContext({
    baseURL: ORIGIN,
    extraHTTPHeaders: { Origin: ORIGIN, Cookie: sessions.boardCookie },
  });
  expect((await board.post(`/api/v1/board/reservations/${id}/approve`)).ok()).toBeTruthy();
  await board.dispose();
  // Nothing is touched on the page: the next check, at most 20 seconds later, brings the answer.
  await expect(card.getByRole("button", { name: "Show Handover QR" })).toHaveCount(0);
  await page.clock.fastForward(20_000);
  await expect(card.getByRole("button", { name: "Show Handover QR" })).toBeVisible();
  await expect(page.getByRole("status").getByText(/approved/i)).toBeVisible();
  await page.request.delete(`/api/v1/reservations/${id}`, { headers: { Origin: ORIGIN } });
});
