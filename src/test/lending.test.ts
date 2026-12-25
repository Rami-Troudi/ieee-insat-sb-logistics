// @vitest-environment node
import type { Client } from "@libsql/client";
import { serializeSignedCookie } from "better-call";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDatabase } from "../worker/database";
import type { Env, UserRole } from "../worker/env";
import { app } from "../worker/index";
import { deliverPushNotifications } from "../worker/push";
import { openTestDatabase } from "./migrations";

const sendNotification = vi.hoisted(() => vi.fn());
// Everything else stays real, so importing something the library does not export fails here too.
vi.mock("web-push", async (importActual) => ({
  ...(await importActual<typeof import("web-push")>()),
  sendNotification,
}));

const origin = "https://app.test";
const secret = "lending-test-secret-more-than-32-characters";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
let client: Client;
let env: Env;
let member: string;
let other: string;
let board: string;

async function seedUser(id: string, role: UserRole) {
  const now = Date.now();
  await client.execute({
    sql: "INSERT INTO user(id,name,email,emailVerified,role,phone,createdAt,updatedAt) VALUES(?,?,?,1,?,'+216 1',?,?)",
    args: [id, id, `${id}@example.test`, role, now, now],
  });
  await client.execute({
    sql: "INSERT INTO session(id,expiresAt,token,createdAt,updatedAt,userId) VALUES(?,?,?,?,?,?)",
    args: [`row-${id}`, now + 60 * DAY, `session-${id}`, now, now, id],
  });
  const cookie = await serializeSignedCookie(
    "__Secure-better-auth.session_token",
    `session-${id}`,
    secret,
    { path: "/", secure: true }
  );
  return cookie.split(";")[0];
}

const call = (method: string, path: string, cookie = "", body?: unknown) =>
  app.request(
    origin + path,
    {
      method,
      headers: { "Content-Type": "application/json", Origin: origin, Cookie: cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env
  );
const get = (path: string, cookie = "") => call("GET", path, cookie);
const post = (path: string, body: unknown = {}, cookie = "") => call("POST", path, cookie, body);
const json = async <T>(response: Response | Promise<Response>) =>
  (await (await response).json()) as T;
const execute = (sql: string, args: Array<string | number> = []) => client.execute({ sql, args });
const count = async (sql: string) => Number((await client.execute(sql)).rows[0].count);
const iso = (time: number) => new Date(time).toISOString();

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
  other = await seedUser("other", "USER");
  board = await seedUser("board", "BOARD");
  for (const [item, units] of [
    ["hdmi", 3],
    ["tv", 1],
  ] as const) {
    await execute(
      "INSERT INTO equipment_items(id,name,description,category,active,created_at,updated_at) VALUES(?,?,'','Display',1,0,0)",
      [item, item.toUpperCase()]
    );
    for (let i = 1; i <= units; i++)
      await execute(
        "INSERT INTO assets(id,equipment_item_id,asset_code,qr_token,state,active,created_at,updated_at) VALUES(?,?,?,?,'AVAILABLE',1,0,0)",
        [`${item}-${i}`, item, `${item}-${i}`, `${item}${i}`.padEnd(64, "0")]
      );
  }
});
afterEach(() => {
  vi.unstubAllGlobals();
  client.close();
});

type Loan = {
  id: string;
  status: string;
  returnAt: string;
  items: Array<{ lineId: string; equipmentItemId: string }>;
  extension: { status: string; returnAt: string; reason: string | null } | null;
};
async function request(items: Record<string, number>, from: number, to: number, cookie = member) {
  const response = await post(
    "/api/v1/reservations",
    {
      pickupAt: iso(from),
      returnAt: iso(to),
      items: Object.entries(items).map(([equipmentItemId, quantity]) => ({
        equipmentItemId,
        quantity,
      })),
    },
    cookie
  );
  expect(response.status).toBe(201);
  return json<Loan>(response);
}
async function approved(items: Record<string, number>, from: number, to: number, cookie = member) {
  const loan = await request(items, from, to, cookie);
  expect((await post(`/api/v1/board/reservations/${loan.id}/approve`, {}, board)).status).toBe(200);
  return loan;
}
const record = (id: string, body: unknown, cookie = board) =>
  post(`/api/v1/board/reservations/${id}/record`, body, cookie);
/** A loan already in the borrower's hands. `dueIn` may be negative for a late one. */
async function borrowed(items: Record<string, number>, dueIn: number, cookie = member) {
  const now = Date.now();
  const loan = await approved(items, now + MINUTE, now + HOUR, cookie);
  await execute("UPDATE reservations SET pickup_at=? WHERE id=?", [now - 1000, loan.id]);
  expect((await record(loan.id, { operation: "GIVE" })).status).toBe(200);
  await execute("UPDATE reservations SET pickup_at=?,return_at=? WHERE id=?", [
    now - 400 * DAY,
    now + dueIn,
    loan.id,
  ]);
  return { ...loan, returnAt: iso(now + dueIn) };
}

describe("bookings after a current loan", () => {
  const free = async (from: number, to: number) =>
    (
      await json<{ available: boolean }>(
        get(
          `/api/v1/equipment/tv/availability?pickupAt=${encodeURIComponent(iso(from))}&returnAt=${encodeURIComponent(iso(to))}`
        )
      )
    ).available;

  it("offers a borrowed unit again from the minute it is due back", async () => {
    const due = Date.parse((await borrowed({ tv: 1 }, 2 * DAY)).returnAt);
    expect(await free(due - MINUTE, due + HOUR)).toBe(false);
    expect(await free(due, due + HOUR)).toBe(true);
    await approved({ tv: 1 }, due + 30 * DAY, due + 31 * DAY, other);
  });

  it("does not promise a late unit for tomorrow, but does for later", async () => {
    await borrowed({ tv: 1 }, -HOUR);
    const now = Date.now();
    expect(await free(now + 12 * HOUR, now + 13 * HOUR)).toBe(false);
    expect(await free(now + 3 * DAY, now + 4 * DAY)).toBe(true);
  });

  it("waits longer for a unit that has been late for longer", async () => {
    await borrowed({ tv: 1 }, -10 * DAY);
    const now = Date.now();
    expect(await free(now + 9 * DAY, now + 9 * DAY + HOUR)).toBe(false);
    expect(await free(now + 11 * DAY, now + 12 * DAY)).toBe(true);
  });
});

describe("asking for more time", () => {
  const ask = (id: string, returnAt: number, cookie = member) =>
    post(`/api/v1/reservations/${id}/extension`, { returnAt: iso(returnAt) }, cookie);
  const answer = (id: string, body: unknown, cookie = board) =>
    post(`/api/v1/board/reservations/${id}/extension`, body, cookie);
  const pending = async () =>
    (await json<{ pending: number }>(get("/api/v1/board/pending-count", board))).pending;

  it("lets the borrower ask and moves the due time once the Board approves", async () => {
    const loan = await borrowed({ tv: 1 }, HOUR);
    const later = Date.parse(loan.returnAt) + DAY;
    const asked = await ask(loan.id, later);
    expect(asked.status).toBe(200);
    expect(await json(asked)).toMatchObject({
      returnAt: loan.returnAt,
      extension: { status: "PENDING", returnAt: iso(later) },
    });
    expect(await pending()).toBe(1);
    expect((await ask(loan.id, later + HOUR)).status).toBe(409);

    const approval = await answer(loan.id, { approve: true });
    expect(await json(approval)).toMatchObject({
      returnAt: iso(later),
      extension: { status: "APPROVED" },
    });
    expect(await pending()).toBe(0);
    expect((await answer(loan.id, { approve: true })).status).toBe(409);
    expect(
      await count(
        "SELECT COUNT(*) count FROM notifications n JOIN notification_emails e ON e.notification_id=n.id WHERE user_id='member' AND type='EXTENSION_APPROVED'"
      )
    ).toBe(1);
  });

  it("keeps the due time and shows the reason when declined", async () => {
    const loan = await borrowed({ tv: 1 }, HOUR);
    await ask(loan.id, Date.parse(loan.returnAt) + DAY);
    await answer(loan.id, { approve: false, reason: "Congress" });
    const seen = await json<Loan>(get(`/api/v1/reservations/${loan.id}`, member));
    expect(seen.returnAt).toBe(loan.returnAt);
    expect(seen.extension).toMatchObject({ status: "DECLINED", reason: "Congress" });
  });

  it("refuses strangers, earlier times and equipment not picked up yet", async () => {
    const loan = await borrowed({ tv: 1 }, HOUR);
    const due = Date.parse(loan.returnAt);
    expect((await ask(loan.id, due + DAY, other)).status).toBe(404);
    expect((await ask(loan.id, due - MINUTE)).status).toBe(400);
    expect((await answer(loan.id, { approve: true }, member)).status).toBe(403);
    const waiting = await approved({ hdmi: 1 }, Date.now() + DAY, Date.now() + 2 * DAY);
    expect((await ask(waiting.id, Date.now() + 3 * DAY)).status).toBe(409);
  });

  it("protects somebody else's booking, also when it arrives after the request", async () => {
    const loan = await borrowed({ tv: 1 }, HOUR);
    const due = Date.parse(loan.returnAt);
    expect((await ask(loan.id, due + 3 * DAY)).status).toBe(200);
    await approved({ tv: 1 }, due + DAY, due + 2 * DAY, other);
    expect((await answer(loan.id, { approve: true })).status).toBe(409);
    expect((await answer(loan.id, { approve: false })).status).toBe(200);
    expect((await ask(loan.id, due + 3 * DAY)).status).toBe(409);
    expect((await ask(loan.id, due + DAY)).status).toBe(200);
  });

  it("closes an unanswered request when everything is back", async () => {
    const loan = await borrowed({ tv: 1 }, HOUR);
    await ask(loan.id, Date.parse(loan.returnAt) + DAY);
    await record(loan.id, { operation: "RETURN" });
    expect(await pending()).toBe(0);
    expect((await json<Loan>(get(`/api/v1/reservations/${loan.id}`, member))).extension).toBeNull();
  });
});

describe("condition at return", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
  const state = async (id: string) =>
    (await execute("SELECT state FROM assets WHERE id=?", [id])).rows[0].state;
  const inventory = async () =>
    (
      await json<
        Array<{
          assets: Array<{ id: string; damage: { id: string; hasPhoto: boolean } | null }>;
        }>
      >(get("/api/v1/board/inventory", board))
    ).flatMap((item) => item.assets);

  it("takes only the damaged unit out of service and tells the Board and the borrower", async () => {
    const loan = await borrowed({ hdmi: 2, tv: 1 }, HOUR);
    const response = await record(loan.id, {
      operation: "RETURN",
      damage: { assetIds: ["hdmi-2"], note: "Bent plug", photo: jpeg },
    });
    expect(response.status).toBe(200);
    expect(await json<Loan>(response)).toMatchObject({ status: "COMPLETED" });
    expect([await state("hdmi-1"), await state("hdmi-2"), await state("tv-1")]).toEqual([
      "AVAILABLE",
      "OUT_OF_SERVICE",
      "AVAILABLE",
    ]);
    expect(
      await count(
        "SELECT COUNT(*) count FROM notifications WHERE type='DAMAGE_REPORTED' AND user_id='board' AND message LIKE '%hdmi-2%Bent plug%'"
      )
    ).toBe(1);
    expect(
      await count(
        "SELECT COUNT(*) count FROM notifications WHERE user_id='member' AND message LIKE '%Damage noted on HDMI: Bent plug%'"
      )
    ).toBe(1);

    const report = (await inventory()).find((asset) => asset.id === "hdmi-2")!.damage!;
    expect(report).toMatchObject({ note: "Bent plug", hasPhoto: true, borrowerName: "member" });
    const photo = await get(`/api/v1/board/damage/${report.id}/photo`, board);
    expect(photo.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await photo.arrayBuffer()).toString("base64")).toBe(jpeg);
    expect((await get(`/api/v1/board/damage/${report.id}/photo`, member)).status).toBe(403);
  });

  it("does not report twice when the phone repeats the request", async () => {
    const loan = await borrowed({ tv: 1 }, HOUR);
    const body = { operation: "RETURN", damage: { assetIds: ["tv-1"], note: "Cracked" } };
    expect((await record(loan.id, body)).status).toBe(200);
    expect((await record(loan.id, body)).status).toBe(409);
    expect(await count("SELECT COUNT(*) count FROM damage_reports")).toBe(1);
  });

  it("changes nothing when the damage is not valid", async () => {
    const loan = await borrowed({ hdmi: 2 }, HOUR);
    const attempt = (damage: object, extra: object = {}) =>
      record(loan.id, { operation: "RETURN", damage, ...extra });
    expect((await attempt({ assetIds: ["tv-1"], note: "Not mine" })).status).toBe(409);
    expect((await attempt({ assetIds: ["hdmi-1"], note: " " })).status).toBe(400);
    expect((await attempt({ assetIds: ["hdmi-1"], note: "x", photo: btoa("<svg/>") })).status).toBe(
      400
    );
    const huge = Buffer.alloc(600 * 1024, 0xff).toString("base64");
    expect((await attempt({ assetIds: ["hdmi-1"], note: "x", photo: huge })).status).toBe(413);
    expect(
      (
        await attempt(
          { assetIds: ["hdmi-1", "hdmi-2"], note: "x" },
          { quantities: { [loan.items[0].lineId]: 1 } }
        )
      ).status
    ).toBe(409);
    expect(await count("SELECT COUNT(*) count FROM damage_reports")).toBe(0);
    expect(await count("SELECT COUNT(*) count FROM damage_photos")).toBe(0);
    expect(await count("SELECT COUNT(*) count FROM assets WHERE state='BORROWED'")).toBe(2);
  });

  it("warns when an approved reservation can no longer be served, and closes after repair", async () => {
    const loan = await borrowed({ tv: 1 }, HOUR);
    await approved({ tv: 1 }, Date.now() + DAY, Date.now() + 2 * DAY, other);
    await record(loan.id, { operation: "RETURN", damage: { assetIds: ["tv-1"], note: "Dead" } });
    expect(
      await count(
        "SELECT COUNT(*) count FROM notifications WHERE type='DAMAGE_REPORTED' AND message LIKE '%may now be missing TV%'"
      )
    ).toBe(1);
    await call("PATCH", "/api/v1/board/assets/tv-1", board, { state: "AVAILABLE" });
    expect((await inventory()).find((asset) => asset.id === "tv-1")!.damage).toBeNull();
  });
});

describe("ready-made kits", () => {
  const kit = {
    name: "Workshop",
    description: "For a room",
    items: [
      { equipmentItemId: "hdmi", quantity: 2 },
      { equipmentItemId: "tv", quantity: 1 },
    ],
  };
  const list = () => json<Array<{ name: string; available: boolean }>>(get("/api/v1/kits"));

  it("is offered only when every item is free in its quantity", async () => {
    expect((await post("/api/v1/board/kits", kit, member)).status).toBe(403);
    expect((await post("/api/v1/board/kits", kit, board)).status).toBe(201);
    expect(await list()).toMatchObject([{ name: "Workshop", available: true }]);
    await borrowed({ hdmi: 2 }, HOUR);
    expect(await list()).toMatchObject([{ available: false }]);
  });

  it("is not available with disabled equipment", async () => {
    await post("/api/v1/board/kits", kit, board);
    await execute("UPDATE equipment_items SET active=0 WHERE id='tv'");
    expect(await list()).toMatchObject([{ available: false }]);
  });

  it("can be changed and deleted, with unique names and items", async () => {
    const { id } = await json<{ id: string }>(post("/api/v1/board/kits", kit, board));
    expect((await post("/api/v1/board/kits", { ...kit, name: "workshop" }, board)).status).toBe(
      409
    );
    const twice = { ...kit, name: "Twice", items: [kit.items[0], kit.items[0]] };
    expect((await post("/api/v1/board/kits", twice, board)).status).toBe(400);
    const smaller = { ...kit, items: [kit.items[1]] };
    expect((await call("PUT", `/api/v1/board/kits/${id}`, board, smaller)).status).toBe(200);
    expect(await count("SELECT COUNT(*) count FROM kit_items")).toBe(1);
    expect((await call("DELETE", `/api/v1/board/kits/${id}`, board)).status).toBe(200);
    expect(await list()).toEqual([]);
  });
});

describe("history and statistics", () => {
  it("shows late and damaged loans to the Board only", async () => {
    const onTime = await borrowed({ hdmi: 1 }, -20 * MINUTE);
    await record(onTime.id, { operation: "RETURN" });
    const late = await borrowed({ tv: 1 }, -HOUR);
    await record(late.id, { operation: "RETURN", damage: { assetIds: ["tv-1"], note: "Dead" } });
    const [seen] = await json<Array<Record<string, unknown>>>(
      get("/api/v1/board/reservations", board)
    );
    expect(seen.borrowerHistory).toEqual({ loans: 2, late: 1, damaged: 1 });
    for (const row of await json<object[]>(get("/api/v1/reservations", member)))
      expect(row).not.toHaveProperty("borrowerHistory");
  });

  it("measures loans and the time with nothing left from real pickups", async () => {
    const loan = await borrowed({ tv: 1 }, HOUR);
    const now = Date.now();
    await execute(
      "UPDATE reservation_assets SET actual_pickup_at=?,actual_return_at=?,state='RETURNED' WHERE reservation_id=?",
      [now - 6 * DAY, now - 3 * DAY, loan.id]
    );
    await execute("UPDATE assets SET state='AVAILABLE' WHERE id='tv-1'");
    const result = await json<{
      loans: number;
      equipment: Array<{ id: string; loans: number; nothingLeft: number }>;
    }>(get("/api/v1/board/statistics?days=30", board));
    expect(result.loans).toBe(1);
    expect(result.equipment[0]).toMatchObject({ id: "tv", loans: 1 });
    expect(result.equipment[0].nothingLeft).toBeCloseTo(0.1, 3);
    expect(result.equipment[1]).toMatchObject({ id: "hdmi", loans: 0, nothingLeft: 0 });
    expect((await get("/api/v1/board/statistics?days=7", board)).status).toBe(400);
    expect((await get("/api/v1/board/statistics", member)).status).toBe(403);
  });
});

describe("phone notifications", () => {
  const phone = (name: string) => ({
    endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
    keys: { p256dh: "p", auth: "a" },
  });
  const subscribe = (body: unknown, cookie: string) =>
    post("/api/v1/push/subscription", body, cookie);
  beforeEach(() => {
    env.VAPID_PUBLIC_KEY = "public";
    env.VAPID_PRIVATE_KEY = "private";
    sendNotification.mockReset().mockResolvedValue({});
  });

  it("stays off without keys and accepts only real push services", async () => {
    for (const endpoint of [
      "https://evil.example/push",
      "http://fcm.googleapis.com/x",
      "https://fcm.googleapis.com.evil.example/x",
      "https://127.0.0.1/x",
    ])
      expect((await subscribe({ ...phone("a"), endpoint }, member)).status).toBe(400);
    expect((await subscribe(phone("a"), "")).status).toBe(401);
    env.VAPID_PRIVATE_KEY = undefined;
    expect(await json(get("/api/v1/push/key", member))).toEqual({ publicKey: null });
    expect((await subscribe(phone("a"), member)).status).toBe(503);
  });

  it("sends an important message once, with the right page", async () => {
    expect((await subscribe(phone("board"), board)).status).toBe(201);
    await request({ tv: 1 }, Date.now() + DAY, Date.now() + 2 * DAY);
    expect(await deliverPushNotifications(env)).toEqual({ sent: 1 });
    expect(await deliverPushNotifications(env, Date.now() + 2 * MINUTE)).toEqual({ sent: 0 });
    const [subscription, payload] = sendNotification.mock.calls[0];
    expect(subscription.endpoint).toBe(phone("board").endpoint);
    expect(JSON.parse(payload)).toMatchObject({
      title: "New reservation",
      url: "/board/reservations?status=PENDING",
    });
  });

  it("retries a failure and forgets a phone that is gone", async () => {
    expect((await subscribe(phone("board"), board)).status).toBe(201);
    await request({ tv: 1 }, Date.now() + DAY, Date.now() + 2 * DAY);
    sendNotification.mockRejectedValueOnce({ statusCode: 500 });
    expect(await deliverPushNotifications(env)).toEqual({ sent: 0 });
    sendNotification.mockRejectedValueOnce({ statusCode: 410 });
    await deliverPushNotifications(env, Date.now() + 2 * MINUTE);
    expect(sendNotification).toHaveBeenCalledTimes(2);
    expect(await count("SELECT COUNT(*) count FROM push_subscriptions")).toBe(0);
    expect(await count("SELECT COUNT(*) count FROM notification_pushes")).toBe(0);
  });

  it("gives a shared phone to its latest user and none to disabled accounts", async () => {
    await subscribe(phone("shared"), board);
    await request({ tv: 1 }, Date.now() + DAY, Date.now() + 2 * DAY);
    await subscribe(phone("shared"), member);
    expect(await count("SELECT COUNT(*) count FROM push_subscriptions")).toBe(1);
    expect(await deliverPushNotifications(env)).toEqual({ sent: 0 });

    await call("DELETE", "/api/v1/push/subscription", other, {
      endpoint: phone("shared").endpoint,
    });
    expect(await count("SELECT COUNT(*) count FROM push_subscriptions")).toBe(1);
    await call("DELETE", "/api/v1/push/subscription", member, {
      endpoint: phone("shared").endpoint,
    });
    expect(await count("SELECT COUNT(*) count FROM push_subscriptions")).toBe(0);

    expect((await subscribe(phone("board"), board)).status).toBe(201);
    await request({ hdmi: 1 }, Date.now() + DAY, Date.now() + 2 * DAY);
    await execute("UPDATE user SET disabled_at=1 WHERE id='board'");
    expect(await deliverPushNotifications(env)).toEqual({ sent: 0 });
  });
});

describe("live updates", () => {
  const version = async (cookie: string) =>
    (await json<{ version: string }>(get("/api/v1/pulse", cookie))).version;

  it("changes for the people concerned at every step of a loan, and only then", async () => {
    expect((await get("/api/v1/pulse")).status).toBe(401);
    const stranger = await version(other);
    let borrower = await version(member);
    let staff = await version(board);
    const bothChanged = async () => {
      const next = [await version(member), await version(board)];
      expect(next[0]).not.toBe(borrower);
      expect(next[1]).not.toBe(staff);
      [borrower, staff] = next;
      expect([await version(member), await version(board)]).toEqual(next);
    };

    const loan = await request({ hdmi: 1 }, Date.now() + 5 * MINUTE, Date.now() + DAY);
    await bothChanged();
    expect((await post(`/api/v1/board/reservations/${loan.id}/approve`, {}, board)).status).toBe(
      200
    );
    await bothChanged();
    await execute("UPDATE reservations SET pickup_at=? WHERE id=?", [Date.now() - 1000, loan.id]);
    expect((await record(loan.id, { operation: "GIVE" })).status).toBe(200);
    await bothChanged();
    const later = { returnAt: iso(Date.now() + 2 * DAY) };
    expect((await post(`/api/v1/reservations/${loan.id}/extension`, later, member)).status).toBe(
      200
    );
    expect(await version(board)).not.toBe(staff);
    staff = await version(board);
    expect((await record(loan.id, { operation: "RETURN" })).status).toBe(200);
    await bothChanged();
    expect(await version(other)).toBe(stranger);
  });
});
