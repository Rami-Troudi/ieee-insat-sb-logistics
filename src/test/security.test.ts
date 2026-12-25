// @vitest-environment node
import type { Client } from "@libsql/client";
import { createClient } from "@libsql/client";
import { hashPassword } from "better-auth/crypto";
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { passwordProblem } from "../shared/contracts";
import { signCookieValue } from "../worker/auth";
import { createDatabase } from "../worker/database";
import type { Env, UserRole } from "../worker/env";
import { app } from "../worker/index";
import { backUpDatabase } from "../worker/maintenance";
import { createRuntimeEnv } from "../worker/runtime-env";
import { CLIENT_IP_HEADER, createFloodGuard, networkOf } from "../worker/security";
import { hashSignInCode } from "../worker/sign-in-code";
import { signInBorrower, signInStaff } from "./borrower-sign-in";
import { openTestDatabase, temporaryFolder } from "./migrations";

const origin = "https://app.test";
const secret = "security-test-secret-more-than-32-characters";
const password = "violet-lantern-harbour";
const HOUR = 3_600_000;
let client: Client;
let env: Env;
const cookies = {} as Record<UserRole, string>;

const sessionCookie = (id: string) =>
  `__Secure-better-auth.session_token=${signCookieValue(`token-${id}`, secret)}`;

async function addUser(id: string, role: UserRole) {
  const now = Date.now();
  await client.execute({
    sql: "INSERT INTO user(id,name,email,emailVerified,role,createdAt,updatedAt) VALUES(?,?,?,1,?,?,?)",
    args: [id, id, `${id}@example.test`, role, now, now],
  });
  await client.execute({
    sql: "INSERT INTO session(id,expiresAt,token,createdAt,updatedAt,userId) VALUES(?,?,?,?,?,?)",
    args: [`row-${id}`, now + HOUR, `token-${id}`, now, now, id],
  });
  return sessionCookie(id);
}

type Options = RequestInit & { cookie?: string; ip?: string; json?: unknown };
function request(url: string, { cookie, ip, json, ...init }: Options = {}) {
  const headers = new Headers(init.headers);
  if (cookie) headers.set("Cookie", cookie);
  if (ip) headers.set(CLIENT_IP_HEADER, ip);
  if (json !== undefined) {
    init.method ??= "POST";
    init.body = JSON.stringify(json);
    headers.set("Content-Type", "application/json");
  }
  if (init.method && init.method !== "GET" && !headers.has("Origin")) headers.set("Origin", origin);
  return app.request(origin + url, { ...init, headers }, env);
}

const loan = (quantity = 1, startsIn = 1) => ({
  borrowerType: "PERSON",
  pickupAt: new Date(Date.now() + startsIn * HOUR).toISOString(),
  returnAt: new Date(Date.now() + (startsIn + 1) * HOUR).toISOString(),
  items: [{ equipmentItemId: "meter", quantity }],
});

beforeEach(async () => {
  client = await openTestDatabase();
  env = {
    CLIENT: client,
    DB: createDatabase(client),
    APP_ORIGIN: origin,
    ENVIRONMENT: "test",
    BETTER_AUTH_SECRET: secret,
    API_RATE_LIMIT_PER_MINUTE: 5000,
    AUTH_RATE_LIMIT_PER_MINUTE: 10,
  };
  cookies.USER = await addUser("member", "USER");
  cookies.BOARD = await addUser("board", "BOARD");
  cookies.SUPERADMIN = await addUser("admin", "SUPERADMIN");
  const now = Date.now();
  await client.execute({
    sql: "INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES('a','board','credential','board',?,?,?)",
    args: [await hashPassword(password), now, now],
  });
  await client.execute({
    sql: "INSERT INTO equipment_items(id,name,description,category,active,created_at,updated_at) VALUES('meter','Meter','','Tools',1,?,?)",
    args: [now, now],
  });
  for (const id of ["one", "two"])
    await client.execute({
      sql: "INSERT INTO assets(id,equipment_item_id,asset_code,qr_token,state,active,created_at,updated_at) VALUES(?,'meter',?,?,'AVAILABLE',1,?,?)",
      args: [id, id, id.padEnd(64, "0"), now, now],
    });
});
afterEach(() => client.close());

describe("who may open what", () => {
  /** Every address of the API, read from the app itself, so a new one is checked by itself. */
  const addresses = [
    ...new Map(
      app.routes
        .filter((route) => route.method !== "ALL" && route.path.startsWith("/api/"))
        .map(({ method, path }) => [`${method} ${path}`, { method, path }])
    ).entries(),
  ];
  const call = (method: string, path: string, cookie?: string) =>
    request(path.replace(/:\w+/g, "unknown"), {
      method,
      cookie,
      ...(method !== "GET" && { json: {} }),
    });
  const open = [
    "GET /api/health",
    "GET /api/v1/me",
    "POST /api/v1/auth/borrower",
    "POST /api/v1/auth/board-login",
    "POST /api/v1/auth/sign-out",
    "GET /api/v1/catalogue",
    "GET /api/v1/kits",
    "POST /api/v1/availability",
    "GET /api/v1/equipment/:id/availability",
  ];

  it("refuses guests everywhere except on the short public list", async () => {
    expect(addresses.length).toBeGreaterThan(40);
    const answered: string[] = [];
    for (const [name, { method, path }] of addresses) {
      const { status } = await call(method, path);
      if (status !== 401 && name !== "GET /api/cron/return-reminders") answered.push(name);
    }
    expect(answered.sort()).toEqual([...open].sort());
  });

  it("refuses borrowers on every Board address, and the Board on accounts", async () => {
    const board = addresses.filter(([, { path }]) => path.startsWith("/api/v1/board/"));
    for (const [name, { method, path }] of board) {
      expect([name, (await call(method, path, cookies.USER)).status]).toEqual([name, 403]);
      if (path.startsWith("/api/v1/board/users"))
        expect([name, (await call(method, path, cookies.BOARD)).status]).toEqual([name, 403]);
    }
  });

  it("answers broken input with a clear refusal, never with a crash", async () => {
    const bodies = [
      "",
      "{",
      "null",
      "[]",
      '"x"',
      "7",
      '{"email":{"$ne":1},"items":[null],"id":[]}',
    ];
    const crashed: string[] = [];
    for (const [name, { method, path }] of addresses) {
      if (name.includes("cron") || name.includes("sign-out")) continue;
      const url = path.replace(/:\w+/g, "%27%20OR%201%3D1--");
      const inputs =
        method === "GET" ? ["?offset=x&limit=-1&days=%00&start=1&pickupAt=no&state=1"] : bodies;
      for (const input of inputs) {
        const response = await request(method === "GET" ? url + input : url, {
          method,
          cookie: cookies.SUPERADMIN,
          ...(method !== "GET" && {
            body: input,
            headers: { "Content-Type": "application/json" },
          }),
        });
        if (response.status >= 500) crashed.push(`${name} ${input}`);
      }
    }
    expect(crashed).toEqual([]);
  });

  it("does not show or change another borrower's reservation", async () => {
    const other = await addUser("other", "USER");
    const created = await (
      await request("/api/v1/reservations", { json: loan(), cookie: cookies.USER })
    ).json();
    const url = `/api/v1/reservations/${created.id}`;
    expect((await request(url, { cookie: other })).status).toBe(404);
    expect((await request(url, { method: "DELETE", cookie: other })).status).not.toBe(200);
    expect((await request(url, { cookie: cookies.USER })).status).toBe(200);
  });
});

describe("requests from outside", () => {
  it("refuses changes sent by another site, or without saying from where", async () => {
    for (const from of [
      "https://evil.test",
      "https://app.test.evil.test",
      "http://app.test",
      "null",
    ])
      expect(
        (
          await request("/api/v1/reservations", {
            json: loan(),
            cookie: cookies.USER,
            headers: { Origin: from },
          })
        ).status
      ).toBe(403);
    const bare = await app.request(
      `${origin}/api/v1/reservations`,
      { method: "POST", body: "{}", headers: { Cookie: cookies.USER } },
      env
    );
    expect(bare.status).toBe(403);
  });

  it("refuses oversized bodies", async () => {
    const response = await request("/api/v1/reservations", {
      json: { ...loan(), note: "x".repeat(70_000) },
      cookie: cookies.USER,
    });
    expect(response.status).toBe(413);
  });

  it("closes the old password door completely", async () => {
    for (const url of ["sign-in/email", "sign-in/magic-link", "get-session", "update-user"])
      expect((await request(`/api/auth/${url}`, { json: {} })).status).toBe(404);
  });

  it("counts visitors by their real address, not by the one they claim", async () => {
    env.ENVIRONMENT = "production";
    env.BREVO_API_KEY = undefined;
    env.AUTH_RATE_LIMIT_PER_MINUTE = 1;
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++)
      statuses.push(
        (
          await request("/api/v1/auth/board-login", {
            json: { email: `person${i}@example.test`, password: "wrong" },
            headers: { "x-forwarded-for": `203.0.113.${i}`, "cf-connecting-ip": `203.0.113.${i}` },
          })
        ).status
      );
    expect(statuses).toEqual([401, 429, 429, 429, 429]);
  });

  it("treats a whole IPv6 network as one visitor", () => {
    expect(networkOf("2001:db8:1:2:aaaa::1")).toBe(networkOf("2001:db8:1:2:ffff:1:2:3"));
    expect(networkOf("2001:db8:1:2::1")).not.toBe(networkOf("2001:db8:1:3::1"));
    expect(networkOf("::ffff:203.0.113.9")).toBe("203.0.113.9");
  });

  it("turns a flood away and forgives it a minute later", () => {
    const flooding = createFloodGuard();
    const results = Array.from({ length: 5 }, () => flooding("a", 3, 1000));
    expect(results).toEqual([false, false, false, true, true]);
    expect(flooding("b", 3, 1000)).toBe(false);
    expect(flooding("a", 3, 61_001)).toBe(false);
  });
});

describe("signing in", () => {
  it("says the same for every address, so nobody learns who has an account", async () => {
    await client.execute("UPDATE user SET disabled_at=1 WHERE id='member'");
    const answers = [];
    for (const name of ["board", "admin", "member", "nobody"]) {
      const response = await request("/api/v1/auth/borrower", {
        json: { email: `${name}@example.test` },
      });
      answers.push([response.status, await response.text(), response.headers.get("set-cookie")]);
    }
    for (const answer of answers) expect(answer).toEqual([200, '{"codeRequired":true}', null]);
  });

  it("needs the emailed code after the staff password", async () => {
    const login = (json: object) => request("/api/v1/auth/board-login", { json });
    const email = "board@example.test";
    const first = await login({ email, password });
    expect(await first.json()).toEqual({ codeRequired: true });
    expect(first.headers.get("set-cookie")).toBeNull();
    // A borrower's code for the same mailbox does not open the staff side.
    await request("/api/v1/auth/borrower", { json: { email } });
    await client.execute({
      sql: "UPDATE verification SET value=? WHERE identifier=?",
      args: [
        JSON.stringify({ hash: hashSignInCode(email, "123456", secret), attempts: 0 }),
        `borrower-code:${email}`,
      ],
    });
    expect((await login({ email, password, code: "123456" })).status).toBe(400);

    const done = await signInStaff(env, (url, init) => request(url, init), email, password);
    expect(done.status).toBe(200);
    const [session] = done.headers.getSetCookie();
    expect(session).toMatch(/^__Secure-.*; Path=\/; HttpOnly; SameSite=Lax; .*; Secure$/);
    expect(
      (await request("/api/v1/board/dashboard", { cookie: session.split(";")[0] })).status
    ).toBe(200);
    const audit = await client.execute(
      "SELECT action FROM audit_events WHERE actor_user_id='board'"
    );
    expect(audit.rows.map((row) => row.action)).toContain("STAFF_SIGNED_IN");
  });

  it("destroys a code after five wrong guesses", async () => {
    const email = "member@example.test";
    await request("/api/v1/auth/borrower", { json: { email } });
    await client.execute({
      sql: "UPDATE verification SET value=? WHERE identifier=?",
      args: [
        JSON.stringify({ hash: hashSignInCode(email, "123456", secret), attempts: 0 }),
        `borrower-code:${email}`,
      ],
    });
    for (let i = 0; i < 5; i++)
      expect(
        (await request("/api/v1/auth/borrower", { json: { email, code: `00000${i}` } })).status
      ).toBe(400);
    expect(
      (await request("/api/v1/auth/borrower", { json: { email, code: "123456" } })).status
    ).toBe(400);
  });

  it("sends few codes to one mailbox, from however many places they are asked", async () => {
    const statuses = [];
    for (let i = 0; i < 7; i++)
      statuses.push(
        (
          await request("/api/v1/auth/borrower", {
            json: { email: "member@example.test" },
            ip: `198.51.100.${i}`,
          })
        ).status
      );
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429, 429]);
  });

  it("does not let a stranger lock a Board member out of their own browser", async () => {
    const email = "board@example.test";
    const done = await signInStaff(env, (url, init) => request(url, init), email, password);
    const device = done.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith("sb-staff-device"))!
      .split(";")[0];
    const attempt = (json: object, cookie?: string) =>
      request("/api/v1/auth/board-login", { json: { email, ...json }, cookie });
    const wrong = [];
    for (let i = 0; i < 12; i++) wrong.push((await attempt({ password: "wrong" })).status);
    expect(wrong.at(-1)).toBe(429);
    expect((await attempt({ password })).status).toBe(429);
    expect((await attempt({ password }, device)).status).toBe(200);
    // The mark is signed and belongs to one address.
    expect((await attempt({ password }, `sb-staff-device=${"a".repeat(32)}`)).status).toBe(429);
    // It opens nothing by itself.
    expect((await request("/api/v1/board/dashboard", { cookie: device })).status).toBe(401);
  });

  it("only accepts its own signed cookie, and only the secure one on https", async () => {
    const me = async (cookie: string) =>
      (await (await request("/api/v1/me", { cookie })).json()).user?.id ?? null;
    expect(await me(cookies.USER)).toBe("member");
    expect(await me(cookies.USER.replace("__Secure-", ""))).toBeNull();
    expect(await me("__Secure-better-auth.session_token=token-board")).toBeNull();
    expect(
      await me(
        `__Secure-better-auth.session_token=${signCookieValue("token-board", "another-secret")}`
      )
    ).toBeNull();
    await client.execute("UPDATE session SET expiresAt=1 WHERE userId='member'");
    expect(await me(cookies.USER)).toBeNull();
  });

  it("never makes a new sign-up more than a borrower", async () => {
    const response = await signInBorrower(env, (url, init) => request(url, init), {
      name: "Clever Student",
      email: "clever@example.test",
      phone: "+216 12 345 678",
      ...({ role: "SUPERADMIN", id: "admin" } as object),
    });
    expect((await response.json()).user.role).toBe("USER");
    const { rows } = await client.execute(
      "SELECT role FROM user WHERE email='clever@example.test'"
    );
    expect(rows[0].role).toBe("USER");
  });

  it("refuses passwords that people here would guess first", async () => {
    for (const weak of [
      "short",
      "ieeeinsat2026",
      "IEEE-Insat-2026!!",
      "motdepasse12345",
      "aaaaaaaaaaaaaa",
    ])
      expect(passwordProblem(weak)).not.toBeNull();
    expect(passwordProblem("sonia-trabelsi-1", { name: "Sonia Trabelsi" })).not.toBeNull();
    expect(passwordProblem(password)).toBeNull();
    const created = await request("/api/v1/board/users", {
      json: { name: "New Staff", email: "new@example.test", password: "IEEE-Insat-2026!!" },
      cookie: cookies.SUPERADMIN,
    });
    expect(created.status).toBe(400);
  });
});

describe("staying up", () => {
  it("stops one person from filling the Board's queue", async () => {
    const statuses = [];
    for (let i = 0; i < 6; i++)
      statuses.push(
        (await request("/api/v1/reservations", { json: loan(1, i + 1), cookie: cookies.USER }))
          .status
      );
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
  });

  it("saves many changes that arrive at the same moment", async () => {
    const people = await Promise.all(
      Array.from({ length: 20 }, (_, i) => addUser(`crowd${i}`, "USER"))
    );
    const results = await Promise.all(
      people.flatMap((cookie) => [
        request("/api/v1/reservations", { json: loan(), cookie }),
        request("/api/v1/catalogue", { cookie }),
      ])
    );
    expect(new Set(results.map((response) => response.status))).toEqual(new Set([201, 200]));
  });

  it("shows a change in the catalogue at once although stock is remembered", async () => {
    env.STOCK_CACHE_MS = 60_000;
    const body = loan(2);
    const url = `/api/v1/catalogue?pickupAt=${body.pickupAt}&returnAt=${body.returnAt}`;
    const available = async () => (await (await request(url)).json())[0].available;
    expect(await available()).toBe(true);
    const created = await (
      await request("/api/v1/reservations", { json: body, cookie: cookies.USER })
    ).json();
    await request(`/api/v1/board/reservations/${created.id}/approve`, {
      json: {},
      cookie: cookies.BOARD,
    });
    expect(await available()).toBe(false);
  });

  it("gives the Board open and past reservations separately", async () => {
    const ids = [];
    for (let i = 0; i < 2; i++)
      ids.push(
        (
          await (
            await request("/api/v1/reservations", { json: loan(1, i + 1), cookie: cookies.USER })
          ).json()
        ).id
      );
    await request(`/api/v1/reservations/${ids[0]}`, { method: "DELETE", cookie: cookies.USER });
    const list = async (state: string) =>
      (
        await (
          await request(`/api/v1/board/reservations?state=${state}`, { cookie: cookies.BOARD })
        ).json()
      ).map((r: { id: string }) => r.id);
    expect(await list("open")).toEqual([ids[1]]);
    expect(await list("past")).toEqual([ids[0]]);
  });

  // Four real copies on disk, which a busy computer may need a moment for.
  it("keeps one good backup per day and removes the oldest", { timeout: 30_000 }, async () => {
    const folder = await temporaryFolder();
    await writeFile(path.join(folder, "notes.txt"), "not a backup");
    for (const day of ["01", "02", "03"])
      await backUpDatabase(env, folder, 2, new Date(`2026-05-${day}T10:00:00Z`));
    expect(await backUpDatabase(env, folder, 2, new Date("2026-05-03T20:00:00Z"))).toBeNull();
    const files = (await readdir(folder)).sort();
    expect(files).toEqual([
      "notes.txt",
      "reservations-2026-05-02.db",
      "reservations-2026-05-03.db",
    ]);
    const copy = createClient({
      url: `file:${path.join(folder, files[2]).replaceAll("\\", "/")}`,
    });
    expect((await copy.execute("SELECT COUNT(*) AS n FROM user")).rows[0].n).toBe(3);
    expect((await copy.execute("PRAGMA integrity_check")).rows[0].integrity_check).toBe("ok");
    copy.close();
  });
});

describe("starting on a server", () => {
  const good = {
    TURSO_DATABASE_URL: "file::memory:",
    BETTER_AUTH_SECRET: "q8Zr1Lk0vX3sTn7YbHc5Wd9EuJm2Pa6FgKi4",
    APP_ORIGIN: origin,
  };

  it("is strict unless development is asked for by name", async () => {
    expect((await createRuntimeEnv(good)).ENVIRONMENT).toBe("production");
    expect((await createRuntimeEnv({ ...good, NODE_ENV: "development" })).ENVIRONMENT).toBe(
      "development"
    );
  });

  it("refuses to start with settings that would leave the site open", async () => {
    for (const bad of [
      { BETTER_AUTH_SECRET: "replace-with-a-random-secret-of-at-least-32-characters" },
      { BETTER_AUTH_SECRET: "a".repeat(40) },
      { CRON_SECRET: "short" },
      { CRON_SECRET: good.BETTER_AUTH_SECRET },
      { APP_ORIGIN: undefined },
    ])
      await expect(createRuntimeEnv({ ...good, ...bad })).rejects.toThrow();
  });
});
