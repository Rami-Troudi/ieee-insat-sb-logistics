import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { ORIGIN, SESSIONS_PATH } from "./environment";
import { CODE, setKnownCode, signup } from "./helpers";

const sessions = JSON.parse(readFileSync(SESSIONS_PATH, "utf8"));
test.use({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });

test("the account form survives a visit to the mail app", async ({ page }) => {
  const email = "interrupted@example.test";
  const dialog = page.getByRole("dialog");
  await page.goto("/app/equipment");
  await page.getByRole("main").getByRole("button", { name: "Create an account" }).click();
  await expect(dialog.getByText("Step 1 of 2")).toBeVisible();
  await dialog.getByLabel("Full name").fill("Interrupted Borrower");
  await dialog.getByLabel("Email address").fill(email);

  // The problem is said under its own field, and goes away once corrected.
  const phone = dialog.getByLabel("Phone number");
  await phone.fill("123");
  await dialog.getByLabel("Full name").focus();
  await expect(phone).toHaveAttribute("aria-invalid", "true");
  await expect(phone).toHaveAccessibleDescription(/at least 8 digits/);
  await phone.fill("98 765 432");
  await expect(phone).toHaveAttribute("aria-invalid", "false");

  // A tap beside the form does not throw it away.
  await page.touchscreen.tap(195, 12);
  await expect(dialog.getByLabel("Full name")).toHaveValue("Interrupted Borrower");
  await dialog.getByRole("button", { name: "Send me a code" }).click();
  await expect(dialog.getByText("Step 2 of 2")).toBeVisible();

  // The phone closed the page while the code was being read.
  await page.reload();
  await expect(dialog.getByText(email)).toBeVisible();
  await expect(dialog.getByLabel("Sign-in code")).toHaveValue("");
  await setKnownCode(email);
  await dialog.getByLabel("Sign-in code").fill(CODE);
  await expect(
    page.getByText("Welcome, Interrupted Borrower! Your account is ready.")
  ).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("sb-account-draft"))).toBeNull();
});

test("a failure is explained and stays until it is read", async ({ page, context }) => {
  await signup(page, "Offline Borrower");
  await page.goto("/app/equipment");
  await page
    .getByRole("button", { name: /^Add item/ })
    .first()
    .click();
  await page.goto("/app/selection");
  const send = page.getByRole("button", { name: "Send reservation request" });
  await expect(send).toBeEnabled();

  await context.setOffline(true);
  await send.click();
  const error = page.getByRole("alert").filter({ hasText: "No connection" });
  await expect(error).toBeVisible();
  await page.waitForTimeout(5500);
  await expect(error).toBeVisible();
  await error.getByRole("button", { name: "Dismiss" }).click();
  await expect(error).toHaveCount(0);
  await context.setOffline(false);
});

test("Back returns to the same filters and the same place in the list", async ({ page }) => {
  await page.goto("/app/equipment");
  await page.getByPlaceholder("Search equipment").fill("e");
  await expect(page).toHaveURL(/q=e/);
  await expect(page.getByRole("article").first()).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 150));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  const place = await page.evaluate(() => window.scrollY);

  await page.getByRole("link", { name: "Reservations" }).last().click();
  await expect(page).toHaveTitle(/^My reservations/);
  await page.keyboard.press("Escape");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

  await page.goBack();
  await expect(page).toHaveTitle(/^Equipment/);
  await expect(page.getByPlaceholder("Search equipment")).toHaveValue("e");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place);

  // Opening the page again from the navigation starts fresh.
  await page.getByRole("link", { name: "Equipment" }).last().click();
  await expect(page.getByPlaceholder("Search equipment")).toHaveValue("");
});

test("the keyboard skips the menu and comes back after a dialog", async ({ page }) => {
  await page.goto("/app/equipment");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();

  const opener = page.getByRole("main").getByRole("button", { name: "Create an account" });
  await opener.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
});

test("nothing runs off the screen with very large text", async ({ page, context }) => {
  const [name, value] = sessions.boardCookie.split(/=(.*)/s);
  await context.addCookies([{ name, value, url: ORIGIN }]);
  const browser = await context.newCDPSession(page);
  await browser.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
  for (const path of ["/app/equipment", "/app/selection", "/board", "/board/reservations"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      path
    ).toBeLessThanOrEqual(0);
  }
});

test("losing the connection never reloads the page, and an update does it once", async ({
  page,
  context,
}) => {
  test.skip(!process.env.E2E_BUILT, "Only the finished build has separate files to miss.");
  await signup(page, "Updated Borrower");
  let missing = true;
  await page.route(/\/build\/MyReservations-.*\.js/, (route) =>
    missing ? route.fulfill({ status: 404, body: "Not found" }) : route.continue()
  );
  await page.goto("/app/equipment");
  await page.evaluate(() => Object.assign(window, { untouched: true }));
  await context.setOffline(true);
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => "untouched" in window)).toBe(true);
  await context.setOffline(false);

  // The old file is gone from the server: opening the page loads the new version by itself.
  const reloaded = page.waitForEvent("load");
  await page.getByRole("link", { name: "Reservations" }).last().click();
  missing = false;
  await reloaded;
  await expect(page.getByRole("heading", { name: "My Reservations" })).toBeVisible();
});
