import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";
import { signup } from "./helpers";
import { DATABASE_URL, ORIGIN, SESSIONS_PATH } from "./environment";
const sessions = JSON.parse(readFileSync(SESSIONS_PATH, "utf8"));
async function login(page: Page, cookie: string) {
  await page.context().clearCookies();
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
test("Board assigns project or team before declining; borrowers can cancel future reservations", async ({
  page,
}) => {
  const cookie = await signup(page, "Chapter Borrower");
  await page.goto("/app/equipment");
  await page
    .getByRole("button", { name: /Add item/i })
    .first()
    .click();
  await page.getByRole("link", { name: /View selection/i }).click();
  await expect(page.getByText(/30 minutes/).first()).toBeVisible();
  await page.getByRole("button", { name: /Send reservation request/i }).click();
  await expect(page).toHaveURL(/\/app\/reservations/);
  await login(page, sessions.boardCookie);
  await page.goto("/board/reservations");
  const article = page.locator("article").filter({ hasText: "Chapter Borrower" }).first();
  await article.getByLabel(/Assign project or team/).selectOption("e2e-chapter");
  await expect(article.getByText("Robotics Club").first()).toBeVisible();
  await article.getByRole("button", { name: "Decline", exact: true }).click();
  await page.getByLabel("Reason (optional)").fill("Needed for the congress.");
  await page.getByRole("button", { name: "Decline request", exact: true }).click();
  await expect(article.getByText("Declined", { exact: true })).toBeVisible();
  await login(page, cookie.name + "=" + cookie.value);
  await page.goto("/app/reservations");
  await expect(page.getByText(/declined this request: Needed for the congress\./)).toBeVisible();
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await expect(page.getByText(/Reason: Needed for the congress\./)).toBeVisible();
  const now = Date.now();
  const response = await page.request.post("/api/v1/reservations", {
    headers: { Origin: ORIGIN },
    data: {
      borrowerType: "PERSON",
      pickupAt: new Date(now + 60_000).toISOString(),
      returnAt: new Date(now + 3_600_000).toISOString(),
      items: [{ equipmentItemId: "e2e-meter", quantity: 1 }],
    },
  });
  expect(response.status()).toBe(201);
  const reservation = await response.json();
  await page.goto("/app/reservations");
  await page.getByRole("button", { name: "Cancel reservation", exact: true }).click();
  await page.getByRole("button", { name: "Yes, cancel it", exact: true }).click();
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
  expect(
    (await (await page.request.get("/api/v1/reservations/" + reservation.id)).json()).status
  ).toBe("CANCELLED");
  await login(page, sessions.boardCookie);
  await page.goto("/board/chapters");
  await page.getByLabel("Chapter name").fill("Browser Chapter");
  await page.getByLabel("Short code").fill("BROW");
  await page.getByRole("button", { name: "Add Chapter", exact: true }).click();
  const chapter = page.locator("div.p-4.rounded-xl").filter({ hasText: "Browser Chapter" }).last();
  await expect(chapter.getByRole("heading", { name: "Browser Chapter" })).toBeVisible();
  await chapter.getByRole("button", { name: "Disable", exact: true }).click();
  await expect(chapter.getByRole("button", { name: "Enable", exact: true })).toBeVisible();
  await chapter.getByRole("button", { name: "Enable", exact: true }).click();
  await expect(chapter.getByRole("button", { name: "Disable", exact: true })).toBeVisible();
});
test("older unread notifications remain accessible and all can be marked read", async ({
  page,
}) => {
  await signup(page, "Inbox Borrower");
  const identity = await (await page.request.get("/api/v1/me")).json();
  const db = createClient({ url: DATABASE_URL });
  try {
    await db.batch(
      Array.from({ length: 105 }, (_, i) => ({
        sql: "INSERT INTO notifications(id,user_id,type,title,message,created_at) VALUES(?,?,'TEST',?,'Older test notice',?)",
        args: ["browser-inbox-" + i, identity.user.id, "Inbox notice " + i, Date.now() + i],
      })),
      "write"
    );
  } finally {
    db.close();
  }
  await page.goto("/app/reservations");
  await page.getByRole("button", { name: "Notifications, 105 unread", exact: true }).click();
  await page.getByRole("button", { name: "Load older notifications", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Notifications" }).getByText("Inbox notice 0", { exact: true })
  ).toBeVisible();
  await page.getByRole("button", { name: "Mark all as read", exact: true }).click();
  await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
});
test("catalogue errors are recoverable and invalid dates clear stale results", async ({ page }) => {
  await login(page, sessions.memberCookie);
  await page.route("**/api/v1/catalogue?**", (route) =>
    route.fulfill({ status: 503, json: { error: { message: "Temporary catalogue outage" } } })
  );
  await page.goto("/app/equipment");
  await expect(page.getByText("Temporary catalogue outage")).toBeVisible();
  await page.unroute("**/api/v1/catalogue?**");
  await page.reload();
  await expect(page.getByText("E2E Digital Multimeter", { exact: true })).toBeVisible();
  // The page stayed open until after the chosen pickup.
  await page.clock.setFixedTime(Date.now() + 5 * 86_400_000);
  await page.getByRole("button", { name: "1 week" }).click();
  await expect(page.getByText("The pickup time has passed. Choose a later one.")).toBeVisible();
  await expect(page.getByText("E2E Digital Multimeter", { exact: true })).not.toBeVisible();
});
