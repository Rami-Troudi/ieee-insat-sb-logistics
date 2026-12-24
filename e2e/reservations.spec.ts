import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { CODE, setKnownCode } from "./helpers";
import { SESSIONS_PATH } from "./environment";

const sessions = JSON.parse(await readFile(SESSIONS_PATH, "utf8")) as {
  memberCookie: string;
  boardCookie: string;
  qrToken: string;
};
async function signIn(page: import("@playwright/test").Page, cookie: string) {
  await page.context().addCookies([
    {
      name: cookie.split("=")[0],
      value: cookie.split("=").slice(1).join("="),
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}

test("member requests equipment, Board approves it, and the reservation appears in the schedule", async ({
  page,
}) => {
  await signIn(page, sessions.memberCookie);
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Equipment catalogue" })).toBeVisible();
  await expect(page.getByText("E2E Digital Multimeter")).toBeVisible();
  await page
    .getByRole("button", { name: /Select item/i })
    .first()
    .click();
  await page.getByRole("link", { name: /View selection/i }).click();
  await expect(page.getByRole("heading", { name: "Selected items" })).toBeVisible();
  await page.getByRole("button", { name: /Send reservation request/i }).click();
  await expect(page).toHaveURL(/\/app\/reservations/);
  await expect(page.getByText("Pending", { exact: true }).first()).toBeVisible();

  await signIn(page, sessions.boardCookie);
  await page.goto("/board/reservations");
  await expect(page.getByRole("heading", { name: "Reservation requests" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Alex Member" })).toBeVisible();
  await page.getByRole("button", { name: /Approve reservation/i }).click();
  await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark as handed over" })).toBeVisible();
  const response = await page.request.get("/api/v1/board/reservations");
  const reservations = await response.json();
  const reservation = reservations.find(
    (entry: { borrower: { name: string } }) => entry.borrower.name === "Alex Member"
  );
  await page.goto("/board/scan?res=" + reservation.id);
  await expect(page.getByRole("heading", { name: "Scan reservation" })).toBeVisible();
  await expect(page.getByText("0/1 collected · 0/1 returned")).toBeVisible();
  await page.goto("/board/calendar");
  const today = new Date();
  const pickup = new Date(reservation.pickupAt);
  const daysUntilMonday = (8 - today.getDay()) % 7 || 7;
  const nextMonday = new Date(today);
  nextMonday.setDate(today.getDate() + daysUntilMonday);
  nextMonday.setHours(0, 0, 0, 0);
  if (pickup >= nextMonday) await page.getByRole("button", { name: "Next week" }).click();
  await expect(page.getByText(/Alex Member \(1× E2E Digital Multimeter/).first()).toBeVisible();
});

test("guest signs in with an emailed code and the layout works at a narrow viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app");
  await page
    .getByRole("button", { name: /Select item/i })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: /Sign in to reserve/i })).toBeVisible();
  await page.locator("#borrower-first-name").fill("Browser");
  await page.locator("#borrower-last-name").fill("Borrower");
  await page.getByLabel("Email address").fill("guest@example.test");
  await page.locator("#borrower-phone").fill("+216 98765432");
  await page.getByRole("button", { name: "Send me a sign-in code" }).click();
  await expect(page.getByText(/We sent a 6-digit code/)).toBeVisible();
  expect((await (await page.request.get("/api/v1/me")).json()).user).toBeNull();
  await page.getByLabel(/Sign-in code/).fill("000000");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("wrong or has expired");
  await setKnownCode("guest@example.test");
  await page.getByLabel(/Sign-in code/).fill(CODE);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  const identity = await page.request.get("/api/v1/me");
  expect((await identity.json()).user.email).toBe("guest@example.test");
  await expect(page.locator(".app-shell")).toHaveCSS("display", "block");
});

test("the + button stops at the available quantity without showing the stock", async ({ page }) => {
  await signIn(page, sessions.memberCookie);
  await page.goto("/app/equipment");
  await page.getByLabel("Pick up", { exact: true }).fill("2031-03-03T09:00");
  await page.getByLabel("Return", { exact: true }).fill("2031-03-03T12:00");
  await page.getByRole("button", { name: "Select item: E2E Digital Multimeter" }).click();
  const increase = page.getByRole("button", { name: "Increase E2E Digital Multimeter quantity" });
  await expect(increase).toBeEnabled();
  await expect(page.getByText("Maximum reached")).toHaveCount(0);
  await increase.click();
  await expect(page.getByText("Maximum reached")).toBeVisible();
  await expect(increase).toBeDisabled();
  await page.getByRole("link", { name: "View selection" }).click();
  await expect(page.getByText("Maximum reached for these dates")).toBeVisible();
  await expect(increase).toBeDisabled();
  await page.getByRole("button", { name: "Decrease E2E Digital Multimeter quantity" }).click();
  await expect(increase).toBeEnabled();
});
