// @vitest-environment node
import type { Client } from "@libsql/client";
import { serializeSignedCookie } from "better-call";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDatabase } from "../worker/database";
import {
  deliverNotificationEmails,
  expireUncollectedReservations,
  refreshAllReturnNotifications,
} from "../worker/domain";
import type { Env, UserRole } from "../worker/env";
import { app } from "../worker/index";
import { openTestDatabase } from "./migrations";

const origin = "https://app.test";
const secret = "handover-test-secret-more-than-32-characters";
let client: Client;
let env: Env;
let member: string;
let board: string;

async function seedUser(id: string, role: UserRole) {
  const now = Date.now();
  await client.execute({
    sql: "INSERT INTO user(id,name,email,emailVerified,role,phone,createdAt,updatedAt) VALUES(?,?,?,1,?,'+216 1',?,?)",
    args: [id, id, `${id}@example.test`, role, now, now],
  });
  await client.execute({
    sql: "INSERT INTO session(id,expiresAt,token,createdAt,updatedAt,userId) VALUES(?,?,?,?,?,?)",
    args: [`row-${id}`, now + 3_600_000, `session-${id}`, now, now, id],
  });
  const cookie = await serializeSignedCookie(
    "__Secure-better-auth.session_token",
    `session-${id}`,
    secret,
    { path: "/", secure: true }
  );
  return cookie.split(";")[0];
}

function send(path: string, body: unknown, cookie = "") {
  return app.request(
    origin + path,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin, Cookie: cookie },
      body: JSON.stringify(body),
    },
    env
  );
}

const count = async (sql: string) => Number((await client.execute(sql)).rows[0].count);

beforeEach(async () => {
  client = await openTestDatabase();
  env = {
    CLIENT: client,
    DB: createDatabase(client),
    APP_ORIGIN: origin,
    ENVIRONMENT: "test",
    BETTER_AUTH_SECRET: secret,
    API_RATE_LIMIT_PER_MINUTE: 1200,
    AUTH_RATE_LIMIT_PER_MINUTE: 50,
  };
  member = await seedUser("member", "USER");
  board = await seedUser("board", "BOARD");
  for (const [item, units] of [
    ["hdmi", 3],
    ["tv", 1],
  ] as const) {
    await client.execute({
      sql: "INSERT INTO equipment_items(id,name,description,category,active,created_at,updated_at) VALUES(?,?,'','Display',1,0,0)",
      args: [item, item.toUpperCase()],
    });
    for (let i = 1; i <= units; i++)
      await client.execute({
        sql: "INSERT INTO assets(id,equipment_item_id,asset_code,qr_token,state,active,created_at,updated_at) VALUES(?,?,?,?,'AVAILABLE',1,0,0)",
        args: [`${item}-${i}`, item, `${item}-${i}`, `${item}${i}`.padEnd(64, "0")],
      });
  }
});
afterEach(() => {
  vi.unstubAllGlobals();
  client.close();
});

async function requestLoan() {
  const now = Date.now();
  const response = await send(
    "/api/v1/reservations",
    {
      pickupAt: new Date(now + 60_000).toISOString(),
      returnAt: new Date(now + 3_600_000).toISOString(),
      items: [
        { equipmentItemId: "hdmi", quantity: 2 },
        { equipmentItemId: "tv", quantity: 1 },
      ],
    },
    member
  );
  expect(response.status).toBe(201);
  const loan = (await response.json()) as {
    id: string;
    items: Array<{ lineId: string; equipmentItemId: string }>;
  };
  return {
    id: loan.id,
    hdmi: loan.items.find((item) => item.equipmentItemId === "hdmi")!.lineId,
    tv: loan.items.find((item) => item.equipmentItemId === "tv")!.lineId,
  };
}
async function readyLoan() {
  const loan = await requestLoan();
  expect((await send(`/api/v1/board/reservations/${loan.id}/approve`, {}, board)).status).toBe(200);
  await client.execute({
    sql: "UPDATE reservations SET pickup_at=? WHERE id=?",
    args: [Date.now() - 1000, loan.id],
  });
  return loan;
}
const record = (id: string, body: unknown, cookie = board) =>
  send(`/api/v1/board/reservations/${id}/record`, body, cookie);

describe("request status", () => {
  const get = (path: string, cookie: string) =>
    app.request(origin + path, { headers: { Cookie: cookie } }, env);

  it("counts waiting requests for the Board and shows the borrower why one was declined", async () => {
    const loan = await requestLoan();
    const pending = async () =>
      ((await (await get("/api/v1/board/pending-count", board)).json()) as { pending: number })
        .pending;
    expect(await pending()).toBe(1);
    expect((await get("/api/v1/board/pending-count", member)).status).toBe(403);
    const before = await get(`/api/v1/reservations/${loan.id}`, member);
    expect(await before.json()).toMatchObject({ declineReason: null });
    await send(`/api/v1/board/reservations/${loan.id}/decline`, { reason: "Congress day" }, board);
    expect(await pending()).toBe(0);
    const after = await get(`/api/v1/reservations/${loan.id}`, member);
    expect(await after.json()).toMatchObject({ status: "DECLINED", declineReason: "Congress day" });
  });
});

describe("quantity limits", () => {
  it("says when the limit is reached without revealing the stock", async () => {
    const check = async (quantity: number) => {
      const response = await send("/api/v1/availability", {
        pickupAt: new Date(Date.now() + 60_000).toISOString(),
        returnAt: new Date(Date.now() + 3_600_000).toISOString(),
        items: [{ equipmentItemId: "hdmi", quantity }],
      });
      expect(response.status).toBe(200);
      return (await response.json())[0];
    };
    expect(await check(2)).toEqual({
      equipmentItemId: "hdmi",
      available: true,
      canAddMore: true,
    });
    expect(await check(3)).toMatchObject({ available: true, canAddMore: false });
    expect(await check(4)).toMatchObject({ available: false, canAddMore: false });
  });
});

describe("one-scan handover", () => {
  it("gives and takes back everything with one action each", async () => {
    const loan = await readyLoan();
    expect((await record(loan.id, { operation: "GIVE" }, member)).status).toBe(403);
    expect(await (await record(loan.id, { operation: "GIVE" })).json()).toMatchObject({
      derivedStatus: "BORROWED",
      collectedCount: 3,
    });
    expect(await count("SELECT COUNT(*) count FROM assets WHERE state='BORROWED'")).toBe(3);
    // A double tap must not undo or repeat the handover.
    expect((await record(loan.id, { operation: "GIVE" })).status).toBe(409);
    expect(await (await record(loan.id, { operation: "RETURN" })).json()).toMatchObject({
      status: "COMPLETED",
      returnedCount: 3,
    });
    expect((await record(loan.id, { operation: "RETURN" })).status).toBe(409);
    expect(await count("SELECT COUNT(*) count FROM assets WHERE state='AVAILABLE'")).toBe(4);
  });

  it("keeps the loan open until missing items are returned", async () => {
    const loan = await readyLoan();
    await record(loan.id, { operation: "GIVE" });
    const partial = await record(loan.id, {
      operation: "RETURN",
      quantities: { [loan.hdmi]: 1, [loan.tv]: 1 },
    });
    expect(await partial.json()).toMatchObject({
      status: "APPROVED",
      derivedStatus: "PARTIALLY_RETURNED",
      returnedCount: 2,
    });
    const notice = await client.execute(
      "SELECT message FROM notifications WHERE type='ASSET_RETURNED'"
    );
    expect(notice.rows[0].message).toContain("Still to return: 1 × HDMI");
    expect(
      (await record(loan.id, { operation: "RETURN", quantities: { [loan.hdmi]: 2 } })).status
    ).toBe(409);
    expect(await (await record(loan.id, { operation: "RETURN" })).json()).toMatchObject({
      status: "COMPLETED",
    });
  });

  it("records nothing when one item is out of stock or the request is not approved", async () => {
    const pending = await requestLoan();
    expect((await record(pending.id, { operation: "GIVE" })).status).toBe(409);
    const loan = await readyLoan();
    await client.execute("UPDATE assets SET state='OUT_OF_SERVICE' WHERE id='tv-1'");
    expect((await record(loan.id, { operation: "GIVE" })).status).toBe(409);
    expect(await count("SELECT COUNT(*) count FROM reservation_assets")).toBe(0);
    expect((await record(loan.id, { operation: "GIVE", quantities: { other: 1 } })).status).toBe(
      400
    );
  });
});

describe("Board alerts and borrower messages", () => {
  function captureMail() {
    env.BREVO_API_KEY = "test-only";
    env.BREVO_SENDER_EMAIL = "sender@example.test";
    const mail: Array<{ to: string; subject: string; html: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        mail.push({ to: body.to[0].email, subject: body.subject, html: body.htmlContent });
        return new Response("", { status: 201 });
      })
    );
    return mail;
  }

  it("emails active Board members about a new request, and not once it is answered", async () => {
    await seedUser("former", "BOARD");
    await client.execute("UPDATE user SET disabled_at=1 WHERE id='former'");
    const mail = captureMail();
    await requestLoan();
    await deliverNotificationEmails(env);
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ to: "board@example.test", subject: "New reservation" });
    expect(mail[0].html).toContain("2 × HDMI, 1 × TV");
    expect(mail[0].html).toContain(`${origin}/board/reservations`);

    const answered = await requestLoan();
    await send(
      `/api/v1/board/reservations/${answered.id}/decline`,
      { reason: "Reserved for <an event>" },
      board
    );
    await deliverNotificationEmails(env);
    expect(mail).toHaveLength(2);
    expect(mail[1].to).toBe("member@example.test");
    expect(mail[1].html).toContain("Reason: Reserved for &lt;an event&gt;");
  });

  it("alerts the Board once per late loan", async () => {
    const loan = await readyLoan();
    await record(loan.id, { operation: "GIVE" });
    await client.execute("DELETE FROM notification_emails");
    await client.execute({
      sql: "UPDATE reservations SET pickup_at=?,return_at=? WHERE id=?",
      args: [Date.now() - 7_200_000, Date.now() - 1000, loan.id],
    });
    const mail = captureMail();
    await refreshAllReturnNotifications(env);
    await refreshAllReturnNotifications(env);
    await refreshAllReturnNotifications(env);
    await deliverNotificationEmails(env);
    expect(mail.map((entry) => entry.to).sort()).toEqual([
      "board@example.test",
      "member@example.test",
    ]);
  });

  it("does not blame the borrower when the Board never answered", async () => {
    await requestLoan();
    await expireUncollectedReservations(env, Date.now() + 32 * 60_000);
    expect(
      await count("SELECT COUNT(*) count FROM notifications WHERE type='REQUEST_EXPIRED'")
    ).toBe(1);
    expect(
      await count("SELECT COUNT(*) count FROM notifications WHERE type='PICKUP_EXPIRED'")
    ).toBe(0);
  });
});

describe("borrower sign-in code", () => {
  const profile = { name: "Real Owner", email: "member@example.test" };
  const signIn = (body: object) => send("/api/v1/auth/borrower", { ...profile, ...body });
  function captureCode() {
    env.BREVO_API_KEY = "test-only";
    env.BREVO_SENDER_EMAIL = "sender@example.test";
    const sent: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        sent.push(JSON.parse(String(init.body)).subject.slice(0, 6));
        return new Response("", { status: 201 });
      })
    );
    return sent;
  }

  it("signs in only with the emailed code, once, and changes nothing before that", async () => {
    const sent = captureCode();
    const requested = await signIn({});
    expect(await requested.json()).toEqual({ codeRequired: true });
    expect(requested.headers.get("set-cookie")).toBeNull();
    expect((await client.execute("SELECT name FROM user WHERE id='member'")).rows[0].name).toBe(
      "member"
    );
    expect(sent[0]).toMatch(/^\d{6}$/);
    const stored = await client.execute("SELECT value FROM verification");
    expect(String(stored.rows[0].value)).not.toContain(sent[0]);
    const ok = await signIn({ code: sent[0] });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).toContain("session_token");
    expect((await signIn({ code: sent[0] })).status).toBe(400);
  });

  it("signs a returning borrower in with email and code, keeping their details", async () => {
    const sent = captureCode();
    const email = profile.email;
    await send("/api/v1/auth/borrower", { email });
    const response = await send("/api/v1/auth/borrower", { email, code: sent[0] });
    expect(response.headers.get("set-cookie")).toContain("session_token");
    expect(await response.json()).toMatchObject({
      created: false,
      user: { name: "member" },
    });
    const kept = await client.execute("SELECT phone FROM user WHERE id='member'");
    expect(kept.rows[0].phone).toBe("+216 1");
  });

  it("asks a new borrower for their details once, with the same code", async () => {
    const sent = captureCode();
    const email = "new@example.test";
    const post = (body: object) => send("/api/v1/auth/borrower", { email, ...body });
    await post({});
    const wrong = sent[0] === "000000" ? "000001" : "000000";
    expect((await post({ code: wrong })).status).toBe(400);
    const verified = await post({ code: sent[0] });
    expect(await verified.json()).toEqual({ profileRequired: true });
    expect(verified.headers.get("set-cookie")).toBeNull();
    expect(await count("SELECT COUNT(*) count FROM user WHERE email='new@example.test'")).toBe(0);
    const created = await post({ code: sent[0], name: "New Borrower", phone: "+216 98 765 432" });
    expect(created.headers.get("set-cookie")).toContain("session_token");
    expect((await post({ code: sent[0] })).status).toBe(400);
  });

  it("creates a borrower account from the whole form, whatever role is asked for", async () => {
    const sent = captureCode();
    const form = {
      email: "form@example.test",
      name: "Form Borrower",
      phone: "+216 98 765 432",
      membership: "EXTERNAL",
      role: "SUPERADMIN",
    };
    expect(await (await send("/api/v1/auth/borrower", form)).json()).toEqual({
      codeRequired: true,
    });
    const response = await send("/api/v1/auth/borrower", { ...form, code: sent[0] });
    expect(await response.json()).toMatchObject({ created: true, user: { role: "USER" } });
    expect(
      (await client.execute("SELECT role,membership FROM user WHERE email='form@example.test'"))
        .rows[0]
    ).toMatchObject({ role: "USER", membership: "EXTERNAL" });
  });

  it("needs a phone number the Board can call, and keeps the code while it is corrected", async () => {
    const sent = captureCode();
    const form = { email: "phone@example.test", name: "Phone Borrower" };
    await send("/api/v1/auth/borrower", form);
    for (const phone of [undefined, "", "call me", "+216 12"]) {
      const refused = await send("/api/v1/auth/borrower", { ...form, phone, code: sent[0] });
      expect(refused.status).toBe(400);
      expect((await refused.json()).error.message).toContain("phone number");
    }
    expect(await count("SELECT COUNT(*) count FROM user WHERE email='phone@example.test'")).toBe(0);
    const created = await send("/api/v1/auth/borrower", {
      ...form,
      phone: "98 765 432",
      code: sent[0],
    });
    expect(created.status).toBe(200);
  });

  it("locks a code after five wrong guesses and rejects expired codes", async () => {
    const sent = captureCode();
    await signIn({});
    const wrong = sent[0] === "000000" ? "000001" : "000000";
    for (let i = 0; i < 5; i++) expect((await signIn({ code: wrong })).status).toBe(400);
    expect((await signIn({ code: sent[0] })).status).toBe(400);
    await signIn({});
    await client.execute("UPDATE verification SET expiresAt=1");
    expect((await signIn({ code: sent[1] })).status).toBe(400);
  });

  it("limits codes per email and refuses clearly when production email is missing", async () => {
    captureCode();
    for (let i = 0; i < 5; i++) expect((await signIn({})).status).toBe(200);
    expect((await signIn({})).status).toBe(429);
    env.ENVIRONMENT = "production";
    env.BREVO_API_KEY = undefined;
    expect((await signIn({ email: "someone@example.test" })).status).toBe(503);
  });
});

describe("removing stock while a loan is late", () => {
  const remove = (id: string, state: string) =>
    app.request(
      `${origin}/api/v1/board/assets/${id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Origin: origin, Cookie: board },
        body: JSON.stringify({ state }),
      },
      env
    );
  async function approvedLoan(id: string, pickup: number, due: number, quantity: number) {
    await client.execute({
      sql: "INSERT INTO reservations(id,requested_by_user_id,borrower_type,borrower_user_id,pickup_at,return_at,status,created_at,updated_at) VALUES(?,'member','PERSON','member',?,?,'APPROVED',0,0)",
      args: [id, pickup, due],
    });
    await client.execute({
      sql: "INSERT INTO reservation_lines(id,reservation_id,equipment_item_id,quantity) VALUES(?,?,'hdmi',?)",
      args: [`line-${id}`, id, quantity],
    });
  }

  it.each(["RETIRED", "OUT_OF_SERVICE"])(
    "keeps enough units for a later booking (%s)",
    async (state) => {
      // Three cables: one is late, and a booking tomorrow needs the other two.
      const now = Date.now();
      await approvedLoan("late", now - 7_200_000, now - 3_600_000, 1);
      await client.execute(
        "INSERT INTO reservation_assets(id,reservation_id,reservation_line_id,asset_id,state,actual_pickup_at,created_at,updated_at) VALUES('late-unit','late','line-late','hdmi-1','BORROWED',0,0,0)"
      );
      await client.execute("UPDATE assets SET state='BORROWED' WHERE id='hdmi-1'");
      await approvedLoan("later", now + 86_400_000, now + 90_000_000, 2);

      const blocked = await remove("hdmi-3", state);
      expect(blocked.status).toBe(409);
      expect(JSON.stringify(await blocked.json())).toContain("late");

      // Once the late cable is back, one of the three really is spare.
      await client.execute("UPDATE reservation_assets SET state='RETURNED' WHERE id='late-unit'");
      await client.execute("UPDATE assets SET state='AVAILABLE' WHERE id='hdmi-1'");
      expect((await remove("hdmi-3", state)).status).toBe(200);
    }
  );
});
