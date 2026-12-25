import { test, expect, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";
import { DATABASE_URL, ORIGIN, SESSIONS_PATH } from "./environment";
import { signup } from "./helpers";

const sessions = JSON.parse(readFileSync(SESSIONS_PATH, "utf8"));
const HOUR = 3_600_000;
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function sql(statement: string, args: Array<string | number> = []) {
  const client = createClient({ url: DATABASE_URL });
  try {
    return (await client.execute({ sql: statement, args })).rows;
  } finally {
    client.close();
  }
}

async function login(page: Page, cookie: string) {
  const [name, value] = cookie.split(/=(.*)/s);
  await page.context().clearCookies();
  await page.context().addCookies([{ name, value, url: ORIGIN, httpOnly: true, sameSite: "Lax" }]);
}

/** Each test has its own borrower, so the shared accounts keep the history other files expect. */
async function newBorrower(page: Page, name: string) {
  const { value } = await signup(page, name);
  const [{ id }] = await sql("SELECT id FROM user WHERE name=?", [name]);
  return { id: String(id), cookie: `better-auth.session_token=${value}` };
}

async function seedEquipment(id: string, name: string, units: number) {
  await sql(
    "INSERT INTO equipment_items(id,name,description,category,active,created_at,updated_at) VALUES(?,?,'','Lending',1,0,0)",
    [id, name]
  );
  for (let unit = 1; unit <= units; unit++)
    await sql(
      "INSERT INTO assets(id,equipment_item_id,asset_code,qr_token,state,active,created_at,updated_at) VALUES(?,?,?,?,'AVAILABLE',1,0,0)",
      [`${id}-${unit}`, id, `${id.toUpperCase()}-${unit}`, `${id}-${unit}`.padEnd(64, "0")]
    );
}

/** A loan of every unit, collected an hour ago and due in an hour. */
async function seedLoan(id: string, borrowerId: string, equipmentId: string, units: number) {
  const now = Date.now();
  await sql(
    "INSERT INTO reservations(id,requested_by_user_id,borrower_type,borrower_user_id,pickup_at,return_at,status,created_at,updated_at) VALUES(?,?,'PERSON',?,?,?,'APPROVED',?,?)",
    [id, borrowerId, borrowerId, now - HOUR, now + HOUR, now, now]
  );
  await sql(
    "INSERT INTO reservation_lines(id,reservation_id,equipment_item_id,quantity) VALUES(?,?,?,?)",
    [`${id}-line`, id, equipmentId, units]
  );
  for (let unit = 1; unit <= units; unit++) {
    await sql(
      "INSERT INTO reservation_assets(id,reservation_id,reservation_line_id,asset_id,state,actual_pickup_at,created_at,updated_at) VALUES(?,?,?,?,'BORROWED',?,?,?)",
      [`${id}-${unit}`, id, `${id}-line`, `${equipmentId}-${unit}`, now - HOUR, now, now]
    );
    await sql("UPDATE assets SET state='BORROWED' WHERE id=?", [`${equipmentId}-${unit}`]);
  }
}

const card = (page: Page, text: string): Locator =>
  page.locator("article").filter({ hasText: text });
async function expectNoSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
}

/** All files share one database, and others count its equipment. */
test.afterAll(async () => {
  const client = createClient({ url: DATABASE_URL });
  const equipment = "(SELECT id FROM equipment_items WHERE category='Lending')";
  const units = `(SELECT id FROM assets WHERE equipment_item_id IN ${equipment})`;
  try {
    await client.executeMultiple(`
      PRAGMA foreign_keys = ON;
      DELETE FROM damage_reports WHERE asset_id IN ${units};
      DELETE FROM reservation_assets WHERE asset_id IN ${units};
      DELETE FROM reservations WHERE id IN
        (SELECT reservation_id FROM reservation_lines WHERE equipment_item_id IN ${equipment});
      DELETE FROM kits WHERE name = 'Room kit';
      DELETE FROM assets WHERE equipment_item_id IN ${equipment};
      DELETE FROM equipment_items WHERE category = 'Lending';
    `);
    expect((await client.execute("PRAGMA foreign_key_check")).rows).toHaveLength(0);
    expect((await client.execute("SELECT id FROM assets")).rows).toHaveLength(2);
  } finally {
    client.close();
  }
});

test("Board prepares a kit and a borrower adds all of it in one tap", async ({ page }) => {
  await seedEquipment("kit-beamer", "Kit beamer", 1);
  await seedEquipment("kit-strip", "Kit power strip", 3);
  await login(page, sessions.boardCookie);
  await page.goto("/board/kits");
  await page.getByRole("button", { name: "New kit" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Room kit");
  await page.getByRole("button", { name: "Add Kit beamer to the kit" }).click();
  await page.getByRole("button", { name: "Add Kit power strip to the kit" }).click();
  await page.getByRole("button", { name: "Increase Kit power strip quantity" }).click();
  await page.getByRole("button", { name: "Save kit" }).click();
  await expect(card(page, "Room kit")).toContainText("2 × Kit power strip");
  await expectNoSidewaysScroll(page);

  await login(page, sessions.memberCookie);
  await page.goto("/app/equipment");
  await page.getByRole("button", { name: "Add everything: Room kit" }).click();
  await expect(page.getByRole("button", { name: "Added: Room kit" })).toBeDisabled();
  await expect(page.getByText("3 items selected")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.getByRole("link", { name: "Review cart and reserve" }).click();
  await expect(page.getByRole("heading", { name: "Selected items" })).toBeVisible();
  await expect(card(page, "Kit power strip")).toContainText("2");
  await expect(card(page, "Kit beamer")).toBeVisible();
});

test("a borrower asks for more time, and sees both answers of the Board", async ({ page }) => {
  await seedEquipment("more-time", "More time speaker", 1);
  const borrower = await newBorrower(page, "Extension Borrower");
  await seedLoan("loan-more-time", borrower.id, "more-time", 1);
  const [{ return_at: due }] = await sql(
    "SELECT return_at FROM reservations WHERE id='loan-more-time'"
  );
  const ask = async () => {
    await login(page, borrower.cookie);
    await page.goto("/app/reservations");
    await card(page, "More time speaker")
      .getByRole("button", { name: "Ask for more time" })
      .click();
    await page.getByRole("button", { name: "+3 days" }).click();
    await page.getByRole("button", { name: "Send to the Board" }).click();
    await expect(card(page, "More time speaker")).toContainText("Waiting for the Board");
    await expect(
      card(page, "More time speaker").getByRole("button", { name: "Ask for more time" })
    ).toHaveCount(0);
    await expectNoSidewaysScroll(page);
    await login(page, sessions.boardCookie);
    await page.goto("/board/reservations?status=PENDING");
    await expect(card(page, "More time speaker")).toContainText("Wants to keep it until");
    await expectNoSidewaysScroll(page);
  };

  await ask();
  await card(page, "More time speaker").getByRole("button", { name: "Give more time" }).click();
  await expect(card(page, "More time speaker")).toHaveCount(0);
  const [{ return_at: extended }] = await sql(
    "SELECT return_at FROM reservations WHERE id='loan-more-time'"
  );
  // The date field works in whole minutes.
  expect(Math.abs(Number(extended) - Number(due) - 72 * HOUR)).toBeLessThan(60_000);

  await ask();
  await card(page, "More time speaker").getByRole("button", { name: "No extra time" }).click();
  await page.getByLabel("Reason (optional)").fill("Needed for the congress");
  await page.getByRole("button", { name: "Refuse more time" }).click();
  await expect(card(page, "More time speaker")).toHaveCount(0);
  await login(page, borrower.cookie);
  await page.goto("/app/reservations");
  await expect(card(page, "More time speaker")).toContainText("Needed for the congress");
});

test("one scan returns a loan with a damaged unit, which stays out until repaired", async ({
  page,
}) => {
  await seedEquipment("damage-lamp", "Damage lamp", 2);
  const borrower = await newBorrower(page, "Damage Borrower");
  await seedLoan("loan-damage", borrower.id, "damage-lamp", 2);
  await login(page, sessions.boardCookie);
  await page.goto("/board/scan?res=loan-damage");
  await page.getByRole("button", { name: "Something is damaged" }).click();
  const confirm = page.getByRole("button", { name: "Everything returned", exact: true });
  await expect(confirm).toBeDisabled();
  await page.getByRole("button", { name: "Damage lamp DAMAGE-LAMP-2" }).click();
  await page.getByLabel("What is wrong?").fill("The plug is bent");
  await page.getByLabel("Add a photo (optional)").setInputFiles({
    name: "plug.png",
    mimeType: "image/png",
    buffer: await page.screenshot(),
  });
  await expect(page.getByRole("img", { name: "Damage" })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await confirm.click();
  await expect(page.getByText(/Everything is back\. The damaged equipment/)).toBeVisible();
  expect(await sql("SELECT id,state FROM assets WHERE equipment_item_id='damage-lamp'")).toEqual([
    expect.objectContaining({ id: "damage-lamp-1", state: "AVAILABLE" }),
    expect.objectContaining({ id: "damage-lamp-2", state: "OUT_OF_SERVICE" }),
  ]);

  await page.goto("/board/reservations");
  await expect(card(page, "Damage lamp")).toContainText("1\u00a0loan · 1\u00a0damaged");
  await page.goto("/board/statistics");
  await expect(
    page.getByRole("listitem").filter({ hasText: "Damage lamp" }).getByText("1 loan")
  ).toBeVisible();
  await expectNoSidewaysScroll(page);

  await page.goto("/board/inventory");
  const lamp = card(page, "Damage lamp");
  await expect(lamp).toContainText("1 damaged");
  await lamp.getByRole("button", { name: "Assets (2)" }).click();
  await expect(lamp).toContainText("The plug is bent");
  await expectNoSidewaysScroll(page);
  await lamp.getByRole("button", { name: "See photo" }).click();
  const photo = page.getByRole("img", { name: "Damage on DAMAGE-LAMP-2" });
  await expect(photo).toBeVisible();
  await expect
    .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await lamp.getByRole("button", { name: "Repaired, back in stock" }).click();
  await expect(lamp.getByText("The plug is bent")).toHaveCount(0);
  expect(await sql("SELECT state FROM assets WHERE id='damage-lamp-2'")).toEqual([
    expect.objectContaining({ state: "AVAILABLE" }),
  ]);
});
