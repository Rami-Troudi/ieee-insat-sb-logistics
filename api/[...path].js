var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/worker/serverless.ts
import { getRequestListener } from "@hono/node-server";

// src/worker/index.ts
import { Hono as Hono14 } from "hono";
import { bodyLimit } from "hono/body-limit";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";

// src/worker/auth.ts
import { createHmac, timingSafeEqual } from "node:crypto";
function safeEqual(left, right) {
  const [a, b] = [left, right].map((value) => createHmac("sha256", "compare").update(value));
  return timingSafeEqual(a.digest(), b.digest());
}
function configuredOrigins(env) {
  return [env.APP_ORIGIN, env.VERCEL_URL, env.VERCEL_PROJECT_PRODUCTION_URL].filter((value) => Boolean(value)).map((value) => {
    const url = new URL(value.includes("://") ? value : `https://${value}`);
    if (url.pathname !== "/" || url.search || url.hash || url.username || url.password)
      throw new Error("Configured URLs must be origins without paths or credentials.");
    if (url.protocol !== "https:" && !(env.ENVIRONMENT !== "production" && ["localhost", "127.0.0.1"].includes(url.hostname)))
      throw new Error("Configured origins must use HTTPS.");
    return url.origin;
  });
}
function isAllowedOrigin(origin, env, requestUrl) {
  try {
    const url = new URL(origin);
    if (url.origin !== origin) return false;
    const allowed = configuredOrigins(env);
    if (allowed.includes(origin)) return true;
    const request = new URL(requestUrl);
    const local = (value) => ["localhost", "127.0.0.1"].includes(value.hostname);
    return ["development", "test"].includes(env.ENVIRONMENT) && local(url) && local(request) && url.protocol === request.protocol && [request.port, "5173", "5174", "5175", "5188", "8787"].includes(url.port);
  } catch {
    return false;
  }
}
function siteOrigin(env, requestUrl) {
  const request = new URL(requestUrl);
  const allowed = configuredOrigins(env);
  const local = ["development", "test"].includes(env.ENVIRONMENT) && ["localhost", "127.0.0.1"].includes(request.hostname);
  if (!local && !allowed.includes(request.origin)) throw new Error("Untrusted deployment origin.");
  return env.APP_ORIGIN ? new URL(env.APP_ORIGIN).origin : request.origin;
}
var makeCookieSignature = (value, secret) => createHmac("sha256", secret).update(value).digest("base64");
var signCookieValue = (value, secret) => encodeURIComponent(`${value}.${makeCookieSignature(value, secret)}`);
function verifyCookieValue(rawValue, secret) {
  let decoded;
  try {
    decoded = decodeURIComponent(rawValue);
  } catch {
    return null;
  }
  const dot = decoded.lastIndexOf(".");
  const value = decoded.slice(0, Math.max(0, dot));
  return value && safeEqual(decoded.slice(dot + 1), makeCookieSignature(value, secret)) ? value : null;
}

// src/shared/contracts.ts
var PICKUP_GRACE_MS = 30 * 6e4;
function isPhoneNumber(value) {
  const digits = value.replace(/\D/g, "").length;
  return /^[+\d\s().-]+$/.test(value) && digits >= 8 && digits <= 15;
}
var PAGE_SIZE = 100;
function pagination(offset = 0, limit2 = PAGE_SIZE) {
  return {
    offset: Number.isFinite(offset) ? Math.max(0, Math.floor(offset)) : 0,
    limit: Number.isFinite(limit2) ? Math.min(PAGE_SIZE, Math.max(1, Math.floor(limit2))) : PAGE_SIZE
  };
}
function passwordProblem(password, owner = {}) {
  if (password.length < 12 || password.length > 128)
    return "Choose a password between 12 and 128 characters.";
  const personal = `${owner.name ?? ""} ${owner.email?.split("@")[0] ?? ""}`.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((part) => part.length > 2);
  const rest = [
    ...personal,
    ..."ieee insat password motdepasse logistics logistique equipment student branch board admin tunis azerty qwerty".split(
      " "
    )
  ].reduce((text2, word) => text2.replaceAll(word, ""), password.toLowerCase());
  const kept = rest.replace(/(19|20)\d\d|0?123456789?0?|[^\p{L}\p{N}]/gu, "");
  return kept.length < 8 || new Set(kept).size < 5 ? "This password is easy to guess. Avoid names, years and words like IEEE or INSAT." : null;
}

// src/worker/domain.ts
import { DateTime as DateTime2 } from "luxon";

// src/worker/security.ts
var DomainError = class extends Error {
  constructor(status, code2, message2) {
    super(message2);
    this.status = status;
    this.code = code2;
  }
};
function jsonError(c, status, code2, message2) {
  return c.json({ error: { code: code2, message: message2 } }, status);
}
async function sameOrigin(c, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(c.req.method)) return next();
  const origin = c.req.header("Origin");
  if (!origin || !isAllowedOrigin(origin, c.env, c.req.url)) {
    return jsonError(c, 403, "FORBIDDEN", "Request origin is not allowed.");
  }
  await next();
}
var CLIENT_IP_HEADER = "x-sb-client-ip";
function networkOf(address) {
  const ip = address.trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const groups = tail === void 0 ? start : [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill("0"), ...end];
  return groups.slice(0, 4).join(":") + "::/64";
}
function clientIp(c) {
  const local = ["development", "test"].includes(c.env.ENVIRONMENT);
  const address = c.req.header(CLIENT_IP_HEADER) ?? (local ? c.req.header("x-forwarded-for")?.split(",", 1)[0] : void 0);
  return address ? networkOf(address) : "unknown";
}
async function isRateLimited(env, key, max, windowMs = 6e4) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const keyHash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const timestamp = Date.now();
  const result = await env.CLIENT.execute({
    sql: `INSERT INTO rate_limit_buckets(key_hash,window_start,count) VALUES(?,?,1)
      ON CONFLICT(key_hash) DO UPDATE SET
        window_start=CASE WHEN rate_limit_buckets.window_start + ? <= excluded.window_start THEN excluded.window_start ELSE rate_limit_buckets.window_start END,
        count=CASE WHEN rate_limit_buckets.window_start + ? <= excluded.window_start THEN 1 ELSE rate_limit_buckets.count + 1 END
      RETURNING count`,
    args: [keyHash, timestamp, windowMs, windowMs]
  });
  return Number(result.rows[0]?.count ?? max + 1) > max;
}
function createFloodGuard(windowMs = 6e4, maxVisitors = 2e4) {
  const visitors = /* @__PURE__ */ new Map();
  return (visitor, max, now = Date.now()) => {
    let entry = visitors.get(visitor);
    if (!entry || now - entry.since >= windowMs) {
      if (visitors.size >= maxVisitors) {
        for (const [key, { since }] of visitors) if (now - since >= windowMs) visitors.delete(key);
      }
      if (visitors.size >= maxVisitors) visitors.clear();
      entry = { since: now, count: 0 };
      visitors.set(visitor, entry);
    }
    return ++entry.count > max;
  };
}

// src/worker/stock.ts
var DAY = 864e5;
function unitsHeldUntil(returnAt, now = Date.now()) {
  return returnAt > now ? returnAt : now + Math.max(DAY, now - returnAt);
}
async function loadStock(tx, equipmentId) {
  const args = equipmentId === void 0 ? [] : [equipmentId];
  const [units, loans] = await Promise.all([
    rows(
      tx,
      `SELECT e.id,COUNT(a.id) AS units FROM equipment_items e
         LEFT JOIN assets a ON a.equipment_item_id=e.id AND a.active=1
          AND a.state NOT IN ('OUT_OF_SERVICE','RETIRED')
        WHERE e.active=1 ${args.length ? "AND e.id=?" : ""} GROUP BY e.id`,
      args
    ),
    rows(
      tx,
      `SELECT l.equipment_item_id,r.id,r.pickup_at,r.return_at,l.quantity,
              COUNT(CASE WHEN ra.state='RETURNED' THEN 1 END) AS returned,
              COUNT(CASE WHEN ra.state='BORROWED' THEN 1 END) AS borrowed
         FROM reservations r JOIN reservation_lines l ON l.reservation_id=r.id
         LEFT JOIN reservation_assets ra ON ra.reservation_line_id=l.id
        WHERE r.id IN (SELECT id FROM reservations WHERE status='APPROVED'
                       UNION SELECT reservation_id FROM reservation_assets WHERE state='BORROWED')
          ${args.length ? "AND l.equipment_item_id=?" : ""}
        GROUP BY l.id`,
      args
    )
  ]);
  const stock = new Map(
    units.map((row) => [row.id, { units: Number(row.units), loans: [] }])
  );
  for (const loan of loans)
    stock.get(String(loan.equipment_item_id))?.loans.push({
      reservationId: String(loan.id),
      pickupAt: Number(loan.pickup_at),
      returnAt: Number(loan.return_at),
      quantity: Number(loan.quantity),
      returned: Number(loan.returned),
      borrowed: Number(loan.borrowed)
    });
  return stock;
}
function freeUnits(stock, equipmentId, pickupAt, returnAt, excludeReservationId = "") {
  const item = stock.get(equipmentId);
  if (!item) return 0;
  const events = [];
  for (const loan of item.loans) {
    if (loan.reservationId === excludeReservationId || loan.pickupAt >= returnAt) continue;
    for (const { held, until } of [
      { held: loan.borrowed, until: unitsHeldUntil(loan.returnAt) },
      { held: loan.quantity - loan.returned - loan.borrowed, until: loan.returnAt }
    ]) {
      if (held <= 0 || until <= pickupAt) continue;
      events.push({ time: Math.max(pickupAt, loan.pickupAt), delta: held });
      events.push({ time: Math.min(returnAt, until), delta: -held });
    }
  }
  events.sort((a, b) => a.time - b.time || a.delta - b.delta);
  let used = 0;
  let peak = 0;
  for (const { delta } of events) {
    used += delta;
    peak = Math.max(peak, used);
  }
  return Math.max(0, item.units - peak);
}
var availableQuantity = async (tx, equipmentId, pickupAt, returnAt, excludeReservationId = "") => freeUnits(
  await loadStock(tx, equipmentId),
  equipmentId,
  pickupAt,
  returnAt,
  excludeReservationId
);
var remembered = /* @__PURE__ */ new WeakMap();
function currentStock(env) {
  if (!env.STOCK_CACHE_MS) return loadStock(env.CLIENT);
  const known = remembered.get(env.CLIENT);
  if (known && Date.now() - known.since < env.STOCK_CACHE_MS) return known.stock;
  const stock = loadStock(env.CLIENT);
  remembered.set(env.CLIENT, { since: Date.now(), stock });
  stock.catch(() => forgetStock(env));
  return stock;
}
var forgetStock = (env) => remembered.delete(env.CLIENT);

// src/worker/extensions.ts
async function currentLoan(tx, reservationId) {
  const loan = await one(
    tx,
    `SELECT r.status,r.return_at,r.requested_by_user_id,
            (SELECT COUNT(*) FROM reservation_assets ra WHERE ra.reservation_id=r.id AND ra.state='BORROWED') AS borrowed
       FROM reservations r WHERE r.id=?`,
    [reservationId]
  );
  if (!loan) throw new DomainError(404, "NOT_FOUND", "Reservation not found.");
  return {
    ownerId: loan.requested_by_user_id,
    returnAt: Number(loan.return_at),
    active: loan.status === "APPROVED" && Number(loan.borrowed) > 0
  };
}
async function assertFreeUntil(tx, reservationId, returnAt, newReturnAt) {
  const lines = await rows(
    tx,
    `SELECT l.equipment_item_id,e.name,
            l.quantity-(SELECT COUNT(*) FROM reservation_assets ra WHERE ra.reservation_line_id=l.id AND ra.state='RETURNED') AS kept
       FROM reservation_lines l JOIN equipment_items e ON e.id=l.equipment_item_id
      WHERE l.reservation_id=?`,
    [reservationId]
  );
  const from = Math.max(returnAt, Date.now());
  for (const line of lines) {
    if (!Number(line.kept)) continue;
    const free = await availableQuantity(
      tx,
      line.equipment_item_id,
      from,
      newReturnAt,
      reservationId
    );
    if (free < Number(line.kept))
      throw new DomainError(
        409,
        "NOT_AVAILABLE",
        `${line.name} is needed for another reservation before that time.`
      );
  }
}
async function requestExtension(env, actor, reservationId, newReturnAt) {
  await write(env, async (tx) => {
    const loan = await currentLoan(tx, reservationId);
    if (loan.ownerId !== actor.id)
      throw new DomainError(404, "NOT_FOUND", "Reservation not found.");
    if (!loan.active)
      throw new DomainError(
        409,
        "NOT_BORROWED",
        "You can ask for more time once you have the equipment."
      );
    if (newReturnAt <= loan.returnAt || newReturnAt <= Date.now())
      throw new DomainError(
        400,
        "INVALID_TIME_RANGE",
        "Choose a return time after the current one."
      );
    const waiting = await one(
      tx,
      "SELECT id FROM extension_requests WHERE reservation_id=? AND status='PENDING'",
      [reservationId]
    );
    if (waiting)
      throw new DomainError(
        409,
        "ALREADY_REQUESTED",
        "The Board has not answered your last request for this loan yet."
      );
    await assertFreeUntil(tx, reservationId, loan.returnAt, newReturnAt);
    await tx.execute({
      sql: "INSERT INTO extension_requests(id,reservation_id,previous_return_at,requested_return_at,created_at) VALUES(?,?,?,?,?)",
      args: [randomId("extension"), reservationId, loan.returnAt, newReturnAt, Date.now()]
    });
    await audit(tx, actor.id, "RESERVATION", reservationId, "EXTENSION_REQUESTED", {
      returnAt: newReturnAt
    });
    await notifyBoard(
      tx,
      "NEW_EXTENSION",
      "More time requested",
      `${actor.name} would like to keep ${await describeLines(tx, reservationId)} until ${shortTime(newReturnAt)} instead of ${shortTime(loan.returnAt)}.`,
      reservationId
    );
  });
  return getReservation(env, reservationId);
}
async function answerExtension(env, actor, reservationId, approve, reason) {
  await write(env, async (tx) => {
    const loan = await currentLoan(tx, reservationId);
    const request = await one(
      tx,
      "SELECT id,requested_return_at FROM extension_requests WHERE reservation_id=? AND status='PENDING'",
      [reservationId]
    );
    if (!request)
      throw new DomainError(409, "ALREADY_ANSWERED", "No extension is waiting for an answer.");
    const newReturnAt = Number(request.requested_return_at);
    const now = Date.now();
    const cleanReason = approve ? null : reason?.trim() || null;
    if (approve) {
      if (!loan.active)
        throw new DomainError(409, "NOT_BORROWED", "This equipment is already back.");
      if (newReturnAt <= now)
        throw new DomainError(409, "INVALID_TIME_RANGE", "The requested time has already passed.");
      await assertFreeUntil(tx, reservationId, loan.returnAt, newReturnAt);
      await tx.execute({
        sql: "UPDATE reservations SET return_at=?,updated_at=? WHERE id=?",
        args: [newReturnAt, now, reservationId]
      });
    }
    await tx.execute({
      sql: "UPDATE extension_requests SET status=?,reason=?,answered_by_user_id=?,answered_at=? WHERE id=?",
      args: [approve ? "APPROVED" : "DECLINED", cleanReason, actor.id, now, request.id]
    });
    await audit(
      tx,
      actor.id,
      "RESERVATION",
      reservationId,
      approve ? "EXTENSION_APPROVED" : "EXTENSION_DECLINED",
      { returnAt: newReturnAt, reason: cleanReason }
    );
    await notify(
      tx,
      loan.ownerId,
      approve ? "EXTENSION_APPROVED" : "EXTENSION_DECLINED",
      approve ? "You have more time" : "No extra time this time",
      approve ? `Your new return time is ${shortTime(newReturnAt)}.` : `Please still return the equipment by ${shortTime(loan.returnAt)}.` + (cleanReason ? ` Reason: ${cleanReason}` : ""),
      reservationId
    );
  });
  return getReservation(env, reservationId, true);
}
function closeExtension(tx, reservationId, now) {
  return tx.execute({
    sql: "UPDATE extension_requests SET status='CLOSED',answered_at=? WHERE reservation_id=? AND status='PENDING'",
    args: [now, reservationId]
  });
}
async function latestExtensions(tx, reservationIds) {
  const found = await rows(
    tx,
    `SELECT reservation_id,status,requested_return_at,reason FROM extension_requests
      WHERE reservation_id IN (${reservationIds.map(() => "?").join(",")}) ORDER BY created_at,rowid`,
    reservationIds
  );
  const latest = /* @__PURE__ */ new Map();
  for (const row of found)
    if (row.status === "CLOSED") latest.delete(row.reservation_id);
    else
      latest.set(row.reservation_id, {
        status: row.status,
        returnAt: new Date(Number(row.requested_return_at)).toISOString(),
        reason: row.reason
      });
  return latest;
}

// src/worker/insights.ts
var DAY2 = 864e5;
var LATE_TOLERANCE = 30 * 6e4;
async function borrowerHistories(tx, userIds, now = Date.now()) {
  const ids = [...new Set(userIds)];
  if (!ids.length) return /* @__PURE__ */ new Map();
  const found = await rows(
    tx,
    `SELECT r.requested_by_user_id AS user_id,COUNT(DISTINCT r.id) AS loans,
            COUNT(DISTINCT CASE WHEN COALESCE(ra.actual_return_at,?)>r.return_at+${LATE_TOLERANCE} THEN r.id END) AS late,
            COUNT(DISTINCT d.reservation_id) AS damaged
       FROM reservations r
       JOIN reservation_assets ra ON ra.reservation_id=r.id AND ra.actual_pickup_at IS NOT NULL
       LEFT JOIN damage_reports d ON d.reservation_id=r.id
      WHERE r.requested_by_user_id IN (${ids.map(() => "?").join(",")})
      GROUP BY r.requested_by_user_id`,
    [now, ...ids]
  );
  return new Map(
    found.map((row) => [
      row.user_id,
      { loans: Number(row.loans), late: Number(row.late), damaged: Number(row.damaged) }
    ])
  );
}
function shareWithNothingLeft(loans, units, start, end) {
  if (!units) return 0;
  const events = loans.map((loan) => ({ from: Math.max(loan.from, start), to: Math.min(loan.to, end) })).filter((loan) => loan.from < loan.to).flatMap((loan) => [
    { time: loan.from, delta: 1 },
    { time: loan.to, delta: -1 }
  ]).sort((a, b) => a.time - b.time || a.delta - b.delta);
  let out = 0;
  let empty = 0;
  events.forEach((event, index2) => {
    out += event.delta;
    if (out >= units) empty += (events[index2 + 1]?.time ?? event.time) - event.time;
  });
  return empty / (end - start);
}
var median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null;
};
async function statistics(env, days, now = Date.now()) {
  const start = now - days * DAY2;
  const [requests, loans, damaged, answers, equipment, units] = await Promise.all([
    one(
      env.CLIENT,
      "SELECT COUNT(*) AS total,COUNT(CASE WHEN status='DECLINED' THEN 1 END) AS declined FROM reservations WHERE created_at>=?",
      [start]
    ),
    one(
      env.CLIENT,
      `SELECT COUNT(DISTINCT r.id) AS total,
              COUNT(DISTINCT CASE WHEN COALESCE(ra.actual_return_at,?)>r.return_at+${LATE_TOLERANCE} THEN r.id END) AS late
         FROM reservations r JOIN reservation_assets ra ON ra.reservation_id=r.id WHERE ra.actual_pickup_at>=?`,
      [now, start]
    ),
    one(
      env.CLIENT,
      "SELECT COUNT(*) AS total FROM damage_reports WHERE created_at>=?",
      [start]
    ),
    rows(
      env.CLIENT,
      `SELECT MIN(a.created_at)-r.created_at AS waited FROM reservations r
         JOIN audit_events a ON a.entity_type='RESERVATION' AND a.entity_id=r.id
          AND a.action IN ('RESERVATION_APPROVED','RESERVATION_DECLINED')
        WHERE r.created_at>=? GROUP BY r.id`,
      [start]
    ),
    rows(
      env.CLIENT,
      `SELECT e.id,e.name,(SELECT COUNT(*) FROM assets a WHERE a.equipment_item_id=e.id AND a.active=1
                AND a.state NOT IN ('OUT_OF_SERVICE','RETIRED')) AS units
         FROM equipment_items e WHERE e.active=1`
    ),
    rows(
      env.CLIENT,
      `SELECT a.equipment_item_id,ra.reservation_id,ra.actual_pickup_at AS picked,COALESCE(ra.actual_return_at,?) AS back
         FROM reservation_assets ra JOIN assets a ON a.id=ra.asset_id
        WHERE ra.actual_pickup_at IS NOT NULL AND COALESCE(ra.actual_return_at,?)>?`,
      [now, now, start]
    )
  ]);
  const waited = median(answers.map((answer) => Number(answer.waited)));
  return {
    days,
    requests: Number(requests?.total ?? 0),
    declined: Number(requests?.declined ?? 0),
    loans: Number(loans?.total ?? 0),
    lateLoans: Number(loans?.late ?? 0),
    damaged: Number(damaged?.total ?? 0),
    answerMinutes: waited === null ? null : Math.round(waited / 6e4),
    equipment: equipment.map((item) => {
      const used = units.filter((unit) => unit.equipment_item_id === item.id);
      return {
        id: item.id,
        name: item.name,
        units: Number(item.units),
        loans: new Set(
          used.filter((unit) => Number(unit.picked) >= start).map((unit) => unit.reservation_id)
        ).size,
        nothingLeft: shareWithNothingLeft(
          used.map((unit) => ({ from: Number(unit.picked), to: Number(unit.back) })),
          Number(item.units),
          start,
          now
        )
      };
    }).sort((a, b) => b.loans - a.loans || a.name.localeCompare(b.name))
  };
}

// src/worker/notification-types.ts
var IMPORTANT = /* @__PURE__ */ new Set([
  "RESERVATION_APPROVED",
  "RESERVATION_DECLINED",
  "RETURN_DUE_SOON",
  "RETURN_OVERDUE",
  "PICKUP_EXPIRED",
  "REQUEST_EXPIRED",
  "EXTENSION_APPROVED",
  "EXTENSION_DECLINED",
  "NEW_RESERVATION",
  "NEW_EXTENSION",
  "BOARD_RETURN_OVERDUE",
  "DAMAGE_REPORTED"
]);
var BOARD_PATHS = {
  NEW_RESERVATION: "/board/reservations?status=PENDING",
  NEW_EXTENSION: "/board/reservations?status=PENDING",
  BOARD_RETURN_OVERDUE: "/board/reservations",
  DAMAGE_REPORTED: "/board/inventory"
};
var isImportant = (type) => IMPORTANT.has(type);
var isForBoard = (type) => type in BOARD_PATHS;
var notificationPath = (type) => BOARD_PATHS[type] ?? "/app/reservations";

// src/worker/push.ts
import { sendNotification } from "web-push";
var MAX_PHONES_PER_USER = 10;
var MAX_ATTEMPTS = 3;
var EXPIRES_AFTER = 2 * 60 * 6e4;
function isPushService(endpoint2) {
  let url;
  try {
    url = new URL(endpoint2);
  } catch {
    return false;
  }
  return url.protocol === "https:" && !url.port && !url.username && (["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(
    url.hostname
  ) || url.hostname.endsWith(".push.apple.com") || url.hostname.endsWith(".notify.windows.com"));
}
var vapid = (env) => env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY ? {
  subject: env.APP_ORIGIN?.startsWith("https:") ? env.APP_ORIGIN : "https://insat.ieee.tn",
  publicKey: env.VAPID_PUBLIC_KEY,
  privateKey: env.VAPID_PRIVATE_KEY
} : null;
var pushPublicKey = (env) => vapid(env)?.publicKey ?? null;
async function savePushSubscription(env, userId, input) {
  if (!vapid(env))
    throw new DomainError(503, "PUSH_NOT_CONFIGURED", "Phone notifications are not available yet.");
  if (!isPushService(input.endpoint))
    throw new DomainError(400, "VALIDATION", "This browser's notifications are not supported.");
  await write(env, async (tx) => {
    await tx.execute({
      sql: "DELETE FROM push_subscriptions WHERE endpoint=? AND user_id<>?",
      args: [input.endpoint, userId]
    });
    await tx.execute({
      sql: `INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth,created_at) VALUES(?,?,?,?,?,?)
            ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh,auth=excluded.auth,created_at=excluded.created_at`,
      args: [
        randomId("push"),
        userId,
        input.endpoint,
        input.keys.p256dh,
        input.keys.auth,
        Date.now()
      ]
    });
    await tx.execute({
      sql: `DELETE FROM push_subscriptions WHERE user_id=? AND id NOT IN
            (SELECT id FROM push_subscriptions WHERE user_id=? ORDER BY created_at DESC LIMIT ${MAX_PHONES_PER_USER})`,
      args: [userId, userId]
    });
  });
}
function removePushSubscription(env, userId, endpoint2) {
  return env.CLIENT.execute({
    sql: "DELETE FROM push_subscriptions WHERE endpoint=? AND user_id=?",
    args: [endpoint2, userId]
  });
}
async function claim(env, now) {
  return write(env, async (tx) => {
    await tx.execute({
      sql: `DELETE FROM notification_pushes WHERE attempts>=${MAX_ATTEMPTS} AND next_attempt_at<=? OR notification_id IN (
              SELECT n.id FROM notifications n JOIN user u ON u.id=n.user_id
               WHERE n.created_at<? OR n.read_at IS NOT NULL OR u.disabled_at IS NOT NULL)`,
      args: [now, now - EXPIRES_AFTER]
    });
    const due = await rows(
      tx,
      `SELECT p.notification_id,p.subscription_id,p.attempts,n.type,n.title,n.message,s.endpoint,s.p256dh,s.auth
         FROM notification_pushes p JOIN notifications n ON n.id=p.notification_id
         JOIN push_subscriptions s ON s.id=p.subscription_id
        WHERE p.next_attempt_at<=? ORDER BY n.created_at LIMIT 50`,
      [now]
    );
    for (const push of due)
      await tx.execute({
        sql: "UPDATE notification_pushes SET attempts=attempts+1,next_attempt_at=? WHERE notification_id=? AND subscription_id=?",
        args: [now + 6e4, push.notification_id, push.subscription_id]
      });
    return due;
  });
}
async function deliverPushNotifications(env, now = Date.now()) {
  const vapidDetails = vapid(env);
  if (!vapidDetails) return { sent: 0 };
  const due = await claim(env, now);
  const results = await Promise.all(
    due.map(async (push) => {
      try {
        await sendNotification(
          { endpoint: push.endpoint, keys: { p256dh: push.p256dh, auth: push.auth } },
          JSON.stringify({
            id: push.notification_id,
            title: push.title,
            body: push.message,
            url: notificationPath(push.type)
          }),
          { vapidDetails, TTL: EXPIRES_AFTER / 1e3, timeout: 4e3, urgency: "high" }
        );
        return "SENT";
      } catch (error) {
        const status = error.statusCode;
        return status === 404 || status === 410 ? "GONE" : "RETRY";
      }
    })
  );
  for (const [index2, result] of results.entries()) {
    const { notification_id, subscription_id } = due[index2];
    if (result === "SENT")
      await env.CLIENT.execute({
        sql: "DELETE FROM notification_pushes WHERE notification_id=? AND subscription_id=?",
        args: [notification_id, subscription_id]
      });
    if (result === "GONE")
      await env.CLIENT.execute({
        sql: "DELETE FROM push_subscriptions WHERE id=?",
        args: [subscription_id]
      });
  }
  return { sent: results.filter((result) => result === "SENT").length };
}

// src/worker/notification-delivery.ts
import { DateTime } from "luxon";

// src/worker/email.ts
async function sendEmail(env, to, subject, htmlContent, idempotencyKey, timeoutMs = 8e3) {
  if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) {
    throw new Error("Email delivery is not configured.");
  }
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": env.BREVO_API_KEY
    },
    body: JSON.stringify({
      sender: {
        email: env.BREVO_SENDER_EMAIL,
        name: env.BREVO_SENDER_NAME ?? "IEEE INSAT SB Equipment Reservations"
      },
      to: [{ email: to }],
      subject,
      htmlContent,
      ...idempotencyKey ? { headers: { idempotencyKey } } : {}
    })
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    if (idempotencyKey && error?.code === "duplicate_parameter") return;
    throw new Error("Email delivery failed");
  }
}
function escapeHtml(value) {
  return value.replace(
    /[&<>"']/g,
    (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[character]
  );
}

// src/worker/notification-delivery.ts
function relevant(row, now) {
  if (!row.user_email || now - Number(row.created_at) > 24 * 60 * 6e4) return false;
  const borrowed = Number(row.borrowed_count) > 0;
  const due = Number(row.return_at);
  const label = DateTime.fromMillis(due, { zone: DISPLAY_TIME_ZONE }).toFormat(
    "ccc, d LLL 'at' HH:mm"
  );
  if (row.type === "RESERVATION_APPROVED")
    return row.status === "APPROVED" && !Number(row.collected_count) && now < Number(row.pickup_at) + PICKUP_GRACE_MS && Number(row.updated_at) <= Number(row.created_at);
  if (row.type === "RETURN_DUE_SOON")
    return row.status === "APPROVED" && borrowed && due > now && due <= now + 60 * 6e4 && row.message.includes(label);
  if (row.type === "NEW_RESERVATION") return row.status === "PENDING";
  if (row.type === "NEW_EXTENSION") return row.status === "APPROVED" && borrowed;
  if (row.type === "REQUEST_EXPIRED") return row.status === "CANCELLED";
  if (row.type === "RETURN_OVERDUE" || row.type === "BOARD_RETURN_OVERDUE")
    return row.status === "APPROVED" && borrowed && due <= now && row.message.includes(label);
  if (row.type === "PICKUP_EXPIRED")
    return row.status === "CANCELLED" && !Number(row.collected_count);
  if (row.type === "RESERVATION_DECLINED") return row.status === "DECLINED";
  return ![
    "RESERVATION_APPROVED",
    "RETURN_DUE_SOON",
    "RETURN_OVERDUE",
    "PICKUP_EXPIRED",
    "RESERVATION_DECLINED"
  ].includes(row.type);
}
function link(env, type) {
  if (!env.APP_ORIGIN) return "";
  const url = new URL(notificationPath(type), env.APP_ORIGIN);
  return `<p><a href="${escapeHtml(url.href)}">${isForBoard(type) ? "Open the Board workspace" : "Open my reservations"}</a></p>`;
}
async function deliverNotificationEmails(env, now = Date.now(), deadline = Date.now() + 16e3) {
  if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) return { sent: 0, skipped: 0, pending: 0 };
  let sent = 0, skipped = 0;
  for (let count = 0; count < 25 && Date.now() + 8e3 < deadline; count++) {
    const token = crypto.randomUUID();
    const claimed = await write(env, async (tx) => {
      const row2 = await one(
        tx,
        "SELECT notification_id FROM notification_emails WHERE (status='PENDING' AND next_attempt_at<=?) OR (status='SENDING' AND (lease_until IS NULL OR lease_until<=?)) ORDER BY next_attempt_at,notification_id LIMIT 1",
        [now, Date.now()]
      );
      if (!row2) return null;
      await tx.execute({
        sql: "UPDATE notification_emails SET status='SENDING',lease_token=?,lease_until=?,first_attempt_at=COALESCE(first_attempt_at,?) WHERE notification_id=?",
        args: [token, Date.now() + 6e4, Date.now(), row2.notification_id]
      });
      return row2.notification_id;
    });
    if (!claimed) break;
    const row = await one(
      env.CLIENT,
      `SELECT ne.notification_id,ne.first_attempt_at,n.type,n.title,n.message,n.created_at,u.email AS user_email,
       r.status,r.pickup_at,r.return_at,r.updated_at,
       (SELECT COUNT(*) FROM reservation_assets WHERE reservation_id=r.id AND state='BORROWED') AS borrowed_count,
       (SELECT COUNT(*) FROM reservation_assets WHERE reservation_id=r.id AND actual_pickup_at IS NOT NULL) AS collected_count
       FROM notification_emails ne JOIN notifications n ON n.id=ne.notification_id
       LEFT JOIN user u ON u.id=n.user_id AND u.disabled_at IS NULL LEFT JOIN reservations r ON r.id=n.reservation_id
       WHERE ne.notification_id=? AND ne.lease_token=?`,
      [claimed, token]
    );
    if (!row || !relevant(row, now) || Date.now() - Number(row.first_attempt_at) > 14 * 6e4) {
      await env.CLIENT.execute({
        sql: "UPDATE notification_emails SET status='SKIPPED',skip_reason=?,lease_token=NULL,lease_until=NULL WHERE notification_id=? AND lease_token=?",
        args: [
          row && Date.now() - Number(row.first_attempt_at) > 14 * 6e4 ? "DELIVERY_UNCERTAIN" : "OBSOLETE",
          claimed,
          token
        ]
      });
      skipped++;
      continue;
    }
    let accepted = false;
    try {
      await sendEmail(
        env,
        row.user_email,
        row.title,
        `<p>${escapeHtml(row.message)}</p>${link(env, row.type)}`,
        claimed,
        Math.min(8e3, deadline - Date.now())
      );
      accepted = true;
      await env.CLIENT.execute({
        sql: "UPDATE notification_emails SET status='SENT',attempts=attempts+1,sent_at=?,next_attempt_at=0,lease_token=NULL,lease_until=NULL WHERE notification_id=? AND lease_token=?",
        args: [Date.now(), claimed, token]
      });
      sent++;
    } catch {
      if (!accepted)
        await env.CLIENT.execute({
          sql: "UPDATE notification_emails SET status='PENDING',attempts=attempts+1,next_attempt_at=?,lease_token=NULL,lease_until=NULL WHERE notification_id=? AND lease_token=?",
          args: [now + 6e4, claimed, token]
        });
    }
  }
  const remaining = await one(
    env.CLIENT,
    "SELECT COUNT(*) AS count FROM notification_emails WHERE status IN ('PENDING','SENDING')"
  );
  return { sent, skipped, pending: Number(remaining?.count ?? 0) };
}

// src/worker/domain.ts
var DISPLAY_TIME_ZONE = "Africa/Tunis";
var DUPLICATE_SCAN_WINDOW_MS = 3e3;
var MAX_WAITING_REQUESTS = 5;
var MAX_REQUESTS_PER_DAY = 20;
var id = (prefix) => `${prefix}_${crypto.randomUUID()}`;
var opaqueToken = () => [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
async function rows(executor, sql2, args = []) {
  const result = await executor.execute({ sql: sql2, args });
  return result.rows;
}
async function one(executor, sql2, args = []) {
  return (await rows(executor, sql2, args))[0] ?? null;
}
async function write(env, operation) {
  const transaction = await env.CLIENT.transaction("write");
  try {
    const result = await operation(transaction);
    await transaction.commit();
    forgetStock(env);
    return result;
  } catch (error) {
    await transaction.rollback().catch(() => void 0);
    throw error;
  } finally {
    transaction.close();
  }
}
function audit(tx, actorId, entityType, entityId, action, data = {}) {
  return tx.execute({
    sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
    args: [id("audit"), actorId, entityType, entityId, action, Date.now(), JSON.stringify(data)]
  });
}
function auditSystem(tx, entityType, entityId, action, data = {}) {
  return tx.execute({
    sql: "INSERT INTO audit_events(id,actor_user_id,actor_type,actor_id,entity_type,entity_id,action,created_at,data) VALUES(?,NULL,'SYSTEM','reservation-maintenance',?,?,?,?,?)",
    args: [id("audit"), entityType, entityId, action, Date.now(), JSON.stringify(data)]
  });
}
async function tell(tx, recipients, type, title, message2, reservationId) {
  const event = id("notification");
  await tx.execute({
    sql: `INSERT INTO notifications(id,user_id,type,title,message,reservation_id,created_at)
          SELECT ?||':'||id,id,?,?,?,?,? FROM user WHERE ${recipients.where}`,
    args: [event, type, title, message2, reservationId, Date.now(), ...recipients.args]
  });
  if (!isImportant(type)) return;
  const sent = "id>=? AND id<?";
  const range = [`${event}:`, `${event};`];
  await tx.execute({
    sql: `INSERT INTO notification_emails(notification_id,status,attempts,next_attempt_at)
          SELECT id,'PENDING',0,0 FROM notifications WHERE ${sent}`,
    args: range
  });
  await tx.execute({
    sql: `INSERT INTO notification_pushes(notification_id,subscription_id)
          SELECT n.id,s.id FROM notifications n JOIN push_subscriptions s ON s.user_id=n.user_id
           WHERE n.${sent.replace("AND id", "AND n.id")}`,
    args: range
  });
}
var notify = (tx, userId, type, title, message2, reservationId = null) => tell(tx, { where: "id=?", args: [userId] }, type, title, message2, reservationId);
var notifyBoard = (tx, type, title, message2, reservationId) => tell(
  tx,
  { where: "role IN ('BOARD','SUPERADMIN') AND disabled_at IS NULL", args: [] },
  type,
  title,
  message2,
  reservationId
);
async function describeLines(tx, reservationId) {
  const lines = await rows(
    tx,
    "SELECT e.name,l.quantity FROM reservation_lines l JOIN equipment_items e ON e.id=l.equipment_item_id WHERE l.reservation_id=? ORDER BY e.name",
    [reservationId]
  );
  return lines.map((line) => `${Number(line.quantity)} \xD7 ${line.name}`).join(", ");
}
var shortTime = (timestamp) => DateTime2.fromMillis(timestamp, { zone: DISPLAY_TIME_ZONE }).toFormat("ccc, d LLL 'at' HH:mm");
async function findAvailableAssets(executor, equipmentItemId, pickupAt, returnAt) {
  return rows(
    executor,
    `SELECT a.id,a.asset_code,a.serial_number,a.state
       FROM assets a
      WHERE a.equipment_item_id=? AND a.active=1
        AND a.state NOT IN ('BORROWED','OUT_OF_SERVICE','RETIRED')
        AND NOT EXISTS (
          SELECT 1
            FROM reservation_assets ra
            INNER JOIN reservations r ON r.id=ra.reservation_id
           WHERE ra.asset_id=a.id
             AND (ra.state='BORROWED' OR (ra.state='RESERVED' AND r.status='APPROVED'
               AND r.pickup_at < ? AND ? < r.return_at))
        )
      ORDER BY a.asset_code ASC`,
    [equipmentItemId, returnAt, pickupAt]
  );
}
async function capacityAndDemand(tx, equipmentItemId) {
  const { units, loans } = (await loadStock(tx, equipmentItemId)).get(equipmentItemId) ?? {
    units: 0,
    loans: []
  };
  const now = Date.now();
  const events = [];
  let lateUnits = 0;
  for (const loan of loans) {
    if (loan.returnAt <= now) {
      lateUnits += loan.borrowed;
      continue;
    }
    const held = Math.max(loan.borrowed, loan.quantity - loan.returned);
    if (held <= 0) continue;
    events.push({ time: loan.pickupAt, delta: held });
    events.push({ time: loan.returnAt, delta: -held });
  }
  events.sort((a, b) => a.time - b.time || a.delta - b.delta);
  let used = lateUnits;
  let peak = lateUnits;
  for (const event of events) {
    used += event.delta;
    peak = Math.max(peak, used);
  }
  return { capacity: units, demand: peak };
}
async function assertCanReduceCapacity(tx, equipmentItemId, reductionCount, actionDescription) {
  if (reductionCount <= 0) return;
  const { capacity, demand: peak } = await capacityAndDemand(tx, equipmentItemId);
  const newCapacity = Math.max(0, capacity - reductionCount);
  if (newCapacity < peak) {
    throw new DomainError(
      409,
      "RESERVATION_CONFLICT",
      `Cannot ${actionDescription} because approved or late loans need ${peak} units at the same time and only ${newCapacity} usable units would remain.`
    );
  }
}
async function checkQuantities(tx, reservationId, pickupAt, returnAt) {
  const lines = await rows(
    tx,
    "SELECT equipment_item_id,quantity FROM reservation_lines WHERE reservation_id=?",
    [reservationId]
  );
  for (const line of lines) {
    if (await availableQuantity(tx, line.equipment_item_id, pickupAt, returnAt, reservationId) < Number(line.quantity))
      throw new DomainError(
        409,
        "RESERVATION_CONFLICT",
        "The requested equipment quantity is no longer available for this window."
      );
  }
}
async function listCatalogue(env, pickupAt, returnAt) {
  const [items, stock] = await Promise.all([
    rows(
      env.CLIENT,
      "SELECT id,name,description,category,image_url AS imageUrl FROM equipment_items WHERE active=1 ORDER BY category,name"
    ),
    currentStock(env)
  ]);
  return items.map((item) => ({
    ...item,
    available: freeUnits(stock, item.id, pickupAt, returnAt) > 0
  }));
}
async function checkSelection(env, pickupAt, returnAt, items) {
  const stock = await currentStock(env);
  return items.map(({ equipmentItemId, quantity }) => {
    const free = freeUnits(stock, equipmentItemId, pickupAt, returnAt);
    return { equipmentItemId, available: quantity <= free, canAddMore: quantity < free };
  });
}
async function finalizeReservationIfFinished(tx, reservationId, now = Date.now()) {
  const reservation = await one(
    tx,
    `SELECT r.id, r.status, r.return_at,
      COALESCE((SELECT SUM(quantity) FROM reservation_lines WHERE reservation_id = r.id), 0) AS total_requested,
      COALESCE((SELECT COUNT(*) FROM reservation_assets WHERE reservation_id = r.id AND state = 'BORROWED'), 0) AS borrowed_count,
      COALESCE((SELECT COUNT(*) FROM reservation_assets WHERE reservation_id = r.id AND state = 'RETURNED'), 0) AS returned_count,
      COALESCE((SELECT COUNT(*) FROM reservation_assets WHERE reservation_id = r.id AND state NOT IN ('RESERVED', 'RELEASED')), 0) AS collected_count
     FROM reservations r
     WHERE r.id = ?`,
    [reservationId]
  );
  if (!reservation || reservation.status !== "APPROVED") {
    return false;
  }
  const returnAt = Number(reservation.return_at);
  const borrowedCount = Number(reservation.borrowed_count);
  const returnedCount = Number(reservation.returned_count);
  const totalRequested = Number(reservation.total_requested);
  const collectedCount = Number(reservation.collected_count);
  if (collectedCount > 0 && borrowedCount === 0) await closeExtension(tx, reservationId, now);
  let shouldComplete = false;
  if (totalRequested > 0 && collectedCount === totalRequested && returnedCount === totalRequested) {
    shouldComplete = true;
  } else if (now >= returnAt && borrowedCount === 0 && collectedCount > 0) {
    await releaseUncollectedAssets(tx, reservationId, now);
    shouldComplete = true;
  }
  if (shouldComplete) {
    await tx.execute({
      sql: "UPDATE reservations SET status='COMPLETED', updated_at=? WHERE id=? AND status='APPROVED'",
      args: [now, reservationId]
    });
    return true;
  }
  return false;
}
async function releaseUncollectedAssets(tx, reservationId, now) {
  const reserved = await rows(
    tx,
    "SELECT asset_id FROM reservation_assets WHERE reservation_id=? AND state='RESERVED'",
    [reservationId]
  );
  await tx.execute({
    sql: "UPDATE reservation_assets SET state='RELEASED',updated_at=? WHERE reservation_id=? AND state='RESERVED'",
    args: [now, reservationId]
  });
  for (const { asset_id } of reserved) {
    const other = await one(
      tx,
      "SELECT COUNT(*) AS count FROM reservation_assets WHERE asset_id=? AND state='RESERVED'",
      [asset_id]
    );
    if (!Number(other?.count ?? 0))
      await tx.execute({
        sql: "UPDATE assets SET state='AVAILABLE',updated_at=? WHERE id=? AND state='RESERVED'",
        args: [now, asset_id]
      });
  }
}
async function expireUncollectedReservationsTx(tx, now, deadline = Infinity) {
  const cutoff = now - PICKUP_GRACE_MS;
  const candidates = await rows(
    tx,
    `SELECT r.id, r.requested_by_user_id, r.status
     FROM reservations r
     WHERE r.status IN ('PENDING', 'APPROVED')
       AND r.pickup_at <= ?
       AND (
         SELECT COUNT(*)
         FROM reservation_assets ra
         WHERE ra.reservation_id = r.id AND ra.actual_pickup_at IS NOT NULL
       ) = 0 ORDER BY r.pickup_at,r.id LIMIT 100`,
    [cutoff]
  );
  let expiredCount = 0;
  for (const r of candidates) {
    if (Date.now() >= deadline) break;
    await tx.execute({
      sql: "UPDATE reservations SET status = 'CANCELLED', pickup_closed_at = ?, updated_at = ? WHERE id = ? AND status IN ('PENDING', 'APPROVED')",
      args: [now, now, r.id]
    });
    await releaseUncollectedAssets(tx, r.id, now);
    const unanswered = r.status === "PENDING";
    if (unanswered)
      await notify(
        tx,
        r.requested_by_user_id,
        "REQUEST_EXPIRED",
        "Request not answered in time",
        "The Board did not answer your request before the pickup time, so it was closed. Please send a new request or contact the Board.",
        r.id
      );
    else
      await notify(
        tx,
        r.requested_by_user_id,
        "PICKUP_EXPIRED",
        "Pickup window expired",
        "Your reservation was cancelled because equipment was not collected within 30 minutes of the scheduled pickup.",
        r.id
      );
    await auditSystem(tx, "RESERVATION", r.id, "RESERVATION_CANCELLED", {
      reason: unanswered ? "NO_BOARD_ANSWER" : "MISSED_PICKUP_30_MIN",
      pickupClosedAt: now
    });
    expiredCount++;
  }
  return expiredCount;
}
async function expireUncollectedReservations(env, now = Date.now(), deadline = Infinity) {
  return write(env, (tx) => expireUncollectedReservationsTx(tx, now, deadline));
}
async function reconcileExpiredReservations(env, now = Date.now(), deadline = Infinity) {
  await write(env, async (tx) => {
    await expireUncollectedReservationsTx(tx, now, deadline);
    const candidates = await rows(
      tx,
      "SELECT id FROM reservations WHERE status='APPROVED' AND NOT EXISTS (SELECT 1 FROM reservation_assets WHERE reservation_id=reservations.id AND state='BORROWED') AND (return_at<=? OR (SELECT COUNT(*) FROM reservation_assets WHERE reservation_id=reservations.id AND state='RETURNED')=(SELECT SUM(quantity) FROM reservation_lines WHERE reservation_id=reservations.id)) ORDER BY updated_at,id LIMIT 100",
      [now]
    );
    for (const { id: id2 } of candidates) {
      if (Date.now() >= deadline) break;
      await finalizeReservationIfFinished(tx, id2, now);
    }
  });
}
async function getReservation(env, reservationId, includeAssets = false) {
  return (await getReservations(env, [reservationId], includeAssets))[0] ?? null;
}
var NO_HISTORY = { loans: 0, late: 0, damaged: 0 };
async function getReservations(env, ids, includeAssets = false) {
  if (!ids.length) return [];
  const executor = env.CLIENT;
  const placeholders = ids.map(() => "?").join(",");
  const reservations2 = await rows(
    executor,
    `SELECT r.id,r.requested_by_user_id,u.name AS requester_name,u.email AS requester_email,
            r.borrower_type,r.borrower_user_id,r.chapter_id,bu.name AS borrower_name,ch.name AS chapter_name,
            r.pickup_at,r.return_at,r.note,r.status,r.created_at,
            CASE WHEN r.status='DECLINED' THEN (
              SELECT json_extract(ae.data,'$.reason') FROM audit_events ae
               WHERE ae.entity_type='RESERVATION' AND ae.entity_id=r.id
                 AND ae.action='RESERVATION_DECLINED' LIMIT 1
            ) END AS decline_reason
       FROM reservations r
       INNER JOIN user u ON u.id=r.requested_by_user_id
       LEFT JOIN user bu ON bu.id=r.borrower_user_id
       LEFT JOIN chapters ch ON ch.id=r.chapter_id
      WHERE r.id IN (${placeholders})`,
    ids
  );
  const lines = await rows(
    executor,
    `SELECT l.reservation_id,l.id,l.equipment_item_id,e.name AS equipment_name,l.quantity,
            ra.asset_id,a.asset_code,ra.state AS asset_state,a.state AS asset_state_now
       FROM reservation_lines l
       INNER JOIN equipment_items e ON e.id=l.equipment_item_id
       LEFT JOIN reservation_assets ra ON ra.reservation_line_id=l.id
       LEFT JOIN assets a ON a.id=ra.asset_id
      WHERE l.reservation_id IN (${placeholders})
      ORDER BY e.name,a.asset_code`,
    ids
  );
  const grouped = /* @__PURE__ */ new Map();
  for (const line of lines) {
    const group = grouped.get(line.reservation_id) ?? [];
    group.push(line);
    grouped.set(line.reservation_id, group);
  }
  const extensions = await latestExtensions(executor, ids);
  const histories = includeAssets ? await borrowerHistories(
    executor,
    reservations2.map((reservation) => reservation.requested_by_user_id)
  ) : null;
  const byId = new Map(reservations2.map((reservation) => [reservation.id, reservation]));
  return ids.flatMap((id2) => {
    const reservation = byId.get(id2);
    if (!reservation) return [];
    const dto = reservationDto(
      reservation,
      grouped.get(id2) ?? [],
      includeAssets,
      extensions.get(id2) ?? null
    );
    if (histories)
      dto.borrowerHistory = histories.get(reservation.requested_by_user_id) ?? NO_HISTORY;
    return [dto];
  });
}
function reservationDto(reservation, lineRows, includeAssets, extension) {
  const grouped = /* @__PURE__ */ new Map();
  const assignmentStates = [];
  for (const line of lineRows) {
    let item = grouped.get(line.id);
    if (!item) {
      item = {
        lineId: line.id,
        equipmentItemId: line.equipment_item_id,
        name: line.equipment_name,
        quantity: Number(line.quantity),
        ...includeAssets ? { assignedAssets: [] } : {}
      };
      grouped.set(line.id, item);
    }
    if (line.asset_state) {
      assignmentStates.push(line.asset_state);
      if (includeAssets && line.asset_id && line.asset_code) {
        item.assignedAssets.push({
          id: line.asset_id,
          assetCode: line.asset_code,
          state: line.asset_state
        });
      }
    }
  }
  const now = Date.now();
  const borrowedCount = assignmentStates.filter((state) => state === "BORROWED").length;
  const returnedCount = assignmentStates.filter((state) => state === "RETURNED").length;
  const collectedCount = assignmentStates.filter(
    (state) => state !== "RESERVED" && state !== "RELEASED"
  ).length;
  let derivedStatus = reservation.status === "COMPLETED" ? "RETURNED" : reservation.status;
  if (borrowedCount > 0 && now > Number(reservation.return_at)) {
    derivedStatus = "OVERDUE";
  } else if (borrowedCount > 0 && returnedCount > 0) {
    derivedStatus = "PARTIALLY_RETURNED";
  } else if (borrowedCount > 0) {
    derivedStatus = "BORROWED";
  } else if (reservation.status === "APPROVED" && now >= Number(reservation.return_at) && borrowedCount === 0 && collectedCount > 0) {
    derivedStatus = "RETURNED";
  } else if (reservation.status === "COMPLETED") {
    derivedStatus = "RETURNED";
  }
  return {
    id: reservation.id,
    requestedBy: {
      id: reservation.requested_by_user_id,
      name: reservation.requester_name,
      email: reservation.requester_email
    },
    borrower: {
      type: reservation.borrower_type,
      id: reservation.borrower_type === "PERSON" ? reservation.borrower_user_id : reservation.chapter_id,
      name: reservation.borrower_type === "PERSON" ? reservation.borrower_name ?? reservation.requester_name : reservation.chapter_name ?? "Inactive chapter"
    },
    items: [...grouped.values()],
    pickupAt: new Date(Number(reservation.pickup_at)).toISOString(),
    returnAt: new Date(Number(reservation.return_at)).toISOString(),
    note: reservation.note,
    declineReason: reservation.decline_reason,
    extension,
    status: reservation.status,
    derivedStatus,
    collectedCount,
    returnedCount,
    totalQuantity: [...grouped.values()].reduce((sum, item) => sum + item.quantity, 0),
    createdAt: new Date(Number(reservation.created_at)).toISOString()
  };
}
async function listReservations(env, ownerId, options = {}) {
  const { offset, limit: limit2 } = pagination(options.offset, options.limit);
  const ids = await rows(
    env.CLIENT,
    "SELECT id FROM reservations WHERE requested_by_user_id=? ORDER BY pickup_at DESC,id LIMIT ? OFFSET ?",
    [ownerId, limit2, offset]
  );
  return getReservations(
    env,
    ids.map(({ id: id2 }) => id2)
  );
}
async function listBoardReservations(env, options = {}) {
  const { limit: limit2, offset } = pagination(options.offset, options.limit);
  const conditions = [];
  const args = [];
  if (options.state)
    conditions.push(`status ${options.state === "open" ? "" : "NOT"} IN ('PENDING','APPROVED')`);
  if (options.start !== void 0 && options.end !== void 0) {
    conditions.push("pickup_at < ? AND ? < return_at");
    args.push(options.end, options.start);
  }
  const where = conditions.length ? ` WHERE ${conditions.join(" AND ")}` : "";
  const order = options.state === "past" ? "pickup_at DESC" : "CASE status WHEN 'PENDING' THEN 0 WHEN 'APPROVED' THEN 1 ELSE 2 END, pickup_at ASC";
  const sql2 = `SELECT id FROM reservations${where} ORDER BY ${order},id LIMIT ? OFFSET ?`;
  args.push(limit2, offset);
  const ids = await rows(env.CLIENT, sql2, args);
  return getReservations(
    env,
    ids.map(({ id: id2 }) => id2),
    true
  );
}
function validateWindow(pickupAt, returnAt, allowStarted = false) {
  if (!Number.isFinite(pickupAt) || !Number.isFinite(returnAt) || pickupAt >= returnAt) {
    throw new DomainError(
      400,
      "INVALID_TIME_RANGE",
      "Choose a pickup time before the return time."
    );
  }
  if (!allowStarted && pickupAt < Date.now()) {
    throw new DomainError(400, "INVALID_TIME_RANGE", "Pickup cannot be in the past.");
  }
}
async function createReservation(env, actor, input) {
  validateWindow(input.pickupAt, input.returnAt);
  if (!input.items.length || input.items.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1)) {
    throw new DomainError(400, "VALIDATION", "Add at least one item with a positive quantity.");
  }
  const duplicateItems = new Set(input.items.map((item) => item.equipmentItemId));
  if (duplicateItems.size !== input.items.length) {
    throw new DomainError(
      400,
      "VALIDATION",
      "Combine duplicate equipment lines into one quantity."
    );
  }
  const reservationId = id("reservation");
  await write(env, async (tx) => {
    const sent = await one(
      tx,
      `SELECT COUNT(CASE WHEN status='PENDING' THEN 1 END) AS waiting,
              COUNT(CASE WHEN created_at>? THEN 1 END) AS today
         FROM reservations WHERE requested_by_user_id=?`,
      [Date.now() - 864e5, actor.id]
    );
    if (Number(sent?.waiting) >= MAX_WAITING_REQUESTS)
      throw new DomainError(
        429,
        "TOO_MANY_REQUESTS",
        `You already have ${MAX_WAITING_REQUESTS} requests waiting for the Board. Cancel one, or wait for an answer.`
      );
    if (Number(sent?.today) >= MAX_REQUESTS_PER_DAY)
      throw new DomainError(
        429,
        "TOO_MANY_REQUESTS",
        "You have sent many requests today. Please try again tomorrow or contact the Board."
      );
    for (const line of input.items) {
      const equipment = await one(
        tx,
        "SELECT id FROM equipment_items WHERE id=? AND active=1",
        [line.equipmentItemId]
      );
      if (!equipment)
        throw new DomainError(
          400,
          "VALIDATION",
          "One of the selected equipment items is unavailable."
        );
      const candidates = await availableQuantity(
        tx,
        line.equipmentItemId,
        input.pickupAt,
        input.returnAt
      );
      if (candidates < line.quantity) {
        throw new DomainError(
          409,
          "NOT_AVAILABLE",
          "There is not enough equipment available for that time range."
        );
      }
    }
    const createdAt = Date.now();
    await tx.execute({
      sql: `INSERT INTO reservations(id,requested_by_user_id,borrower_type,borrower_user_id,chapter_id,pickup_at,return_at,note,status,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?, 'PENDING',?,?)`,
      args: [
        reservationId,
        actor.id,
        "PERSON",
        actor.id,
        null,
        input.pickupAt,
        input.returnAt,
        input.note?.trim() || null,
        createdAt,
        createdAt
      ]
    });
    for (const line of input.items) {
      await tx.execute({
        sql: "INSERT INTO reservation_lines(id,reservation_id,equipment_item_id,quantity) VALUES(?,?,?,?)",
        args: [id("line"), reservationId, line.equipmentItemId, line.quantity]
      });
    }
    await audit(tx, actor.id, "RESERVATION", reservationId, "RESERVATION_CREATED", {
      itemCount: input.items.length
    });
    await notify(
      tx,
      actor.id,
      "RESERVATION_SUBMITTED",
      "Reservation request submitted",
      "Your request is waiting for Board review. We will remind you before borrowed equipment is due back.",
      reservationId
    );
    await notifyBoard(
      tx,
      "NEW_RESERVATION",
      "New reservation",
      `${actor.name} requested ${await describeLines(tx, reservationId)}, from ${shortTime(input.pickupAt)} to ${shortTime(input.returnAt)}. Please approve or decline it.`,
      reservationId
    );
  });
  return getReservation(env, reservationId);
}
async function refreshReturnNotificationsForUser(env, userId, now = Date.now(), deadline = Infinity) {
  const due = await one(
    env.CLIENT,
    `SELECT 1 FROM reservations r JOIN reservation_assets ra ON ra.reservation_id=r.id
      WHERE r.requested_by_user_id=? AND r.status='APPROVED' AND ra.state='BORROWED' AND r.return_at<=? LIMIT 1`,
    [userId, now + 60 * 6e4]
  );
  if (!due) return 0;
  return write(env, async (tx) => {
    const activeLoans = await rows(
      tx,
      "SELECT r.id,r.return_at,COUNT(ra.id) AS borrowed_count FROM reservations r INNER JOIN reservation_assets ra ON ra.reservation_id=r.id WHERE r.requested_by_user_id=? AND r.status='APPROVED' AND ra.state='BORROWED' GROUP BY r.id,r.return_at",
      [userId]
    );
    const todayStart = tunisDayRange(now).start;
    let created = 0;
    for (const loan of activeLoans) {
      if (Date.now() >= deadline) break;
      const returnAt = Number(loan.return_at);
      const dueLabel = DateTime2.fromMillis(returnAt, { zone: DISPLAY_TIME_ZONE }).toFormat(
        "ccc, d LLL 'at' HH:mm"
      );
      if (returnAt > now && returnAt <= now + 60 * 6e4) {
        const priorReminder = await one(
          tx,
          "SELECT id FROM notifications WHERE user_id=? AND reservation_id=? AND type='RETURN_DUE_SOON' AND message LIKE ? LIMIT 1",
          [userId, loan.id, `%${dueLabel}%`]
        );
        if (!priorReminder) {
          await notify(
            tx,
            userId,
            "RETURN_DUE_SOON",
            "Equipment due back soon",
            "Your borrowed equipment is due back by " + dueLabel + ". Please return it to the Board.",
            loan.id
          );
          created++;
        }
      } else if (returnAt <= now) {
        const priorOverdue = await one(
          tx,
          "SELECT id FROM notifications WHERE user_id=? AND reservation_id=? AND type='RETURN_OVERDUE' AND created_at>=? AND message LIKE ? LIMIT 1",
          [userId, loan.id, todayStart, `%${dueLabel}%`]
        );
        if (!priorOverdue) {
          await notify(
            tx,
            userId,
            "RETURN_OVERDUE",
            "Equipment return overdue",
            "The return time (" + dueLabel + ") has passed. Please return the borrowed equipment to the Board as soon as possible.",
            loan.id
          );
          created++;
        }
        const boardAlerted = await one(
          tx,
          "SELECT id FROM notifications WHERE reservation_id=? AND type='BOARD_RETURN_OVERDUE' AND message LIKE ? LIMIT 1",
          [loan.id, `%${dueLabel}%`]
        );
        if (!boardAlerted) {
          const borrower = await one(
            tx,
            "SELECT name,phone FROM user WHERE id=?",
            [userId]
          );
          await notifyBoard(
            tx,
            "BOARD_RETURN_OVERDUE",
            "Equipment not returned",
            `${borrower?.name ?? "A borrower"}${borrower?.phone ? ` (${borrower.phone})` : ""} has not returned everything. ${Number(loan.borrowed_count)} item(s) were due back ${dueLabel}.`,
            loan.id
          );
        }
      }
    }
    return created;
  });
}
async function refreshAllReturnNotifications(env, now = Date.now(), deadline = Infinity) {
  const borrowers = await rows(
    env.CLIENT,
    "SELECT DISTINCT r.requested_by_user_id AS user_id FROM reservations r INNER JOIN reservation_assets ra ON ra.reservation_id=r.id WHERE r.status='APPROVED' AND ra.state='BORROWED' AND r.requested_by_user_id > COALESCE((SELECT value FROM maintenance_state WHERE key='reminder_cursor'),'') ORDER BY user_id LIMIT 100"
  );
  let created = 0;
  for (const borrower of borrowers) {
    if (Date.now() >= deadline) break;
    created += await refreshReturnNotificationsForUser(env, borrower.user_id, now, deadline);
    await env.CLIENT.execute({
      sql: "INSERT INTO maintenance_state(key,value) VALUES('reminder_cursor',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      args: [borrower.user_id]
    });
  }
  if (!borrowers.length)
    await env.CLIENT.execute("DELETE FROM maintenance_state WHERE key='reminder_cursor'");
  return { borrowersChecked: borrowers.length, notificationsCreated: created };
}
async function approveReservation(env, actor, reservationId, _assignments) {
  await write(env, async (tx) => {
    const reservation = await one(
      tx,
      "SELECT status,pickup_at,return_at FROM reservations WHERE id=?",
      [reservationId]
    );
    if (!reservation) throw new DomainError(404, "NOT_FOUND", "Reservation not found.");
    if (reservation.status !== "PENDING")
      throw new DomainError(
        409,
        "RESERVATION_CONFLICT",
        "Only a pending reservation can be approved."
      );
    if (Date.now() >= Number(reservation.pickup_at) + PICKUP_GRACE_MS)
      throw new DomainError(409, "PICKUP_EXPIRED", "The first pickup deadline has expired.");
    await checkQuantities(
      tx,
      reservationId,
      Number(reservation.pickup_at),
      Number(reservation.return_at)
    );
    const timestamp = Date.now();
    await tx.execute({
      sql: "UPDATE reservations SET status='APPROVED',approved_by_user_id=?,updated_at=? WHERE id=? AND status='PENDING'",
      args: [actor.id, timestamp, reservationId]
    });
    await audit(tx, actor.id, "RESERVATION", reservationId, "RESERVATION_APPROVED", {
      allocation: "QUANTITY_ONLY"
    });
    const requester = await one(
      tx,
      "SELECT requested_by_user_id FROM reservations WHERE id=?",
      [reservationId]
    );
    if (requester)
      await notify(
        tx,
        requester.requested_by_user_id,
        "RESERVATION_APPROVED",
        "Reservation approved",
        "Your equipment reservation has been approved. Open your reservations and select Show Handover QR. Present it to the Board for pickup and return.",
        reservationId
      );
  });
  return getReservation(env, reservationId, true);
}
async function declineReservation(env, actor, reservationId, reason) {
  const cleanReason = reason?.trim() || null;
  await write(env, async (tx) => {
    const reservation = await one(
      tx,
      "SELECT status,requested_by_user_id FROM reservations WHERE id=?",
      [reservationId]
    );
    if (!reservation) throw new DomainError(404, "NOT_FOUND", "Reservation not found.");
    if (reservation.status !== "PENDING")
      throw new DomainError(
        409,
        "RESERVATION_CONFLICT",
        "Only a pending reservation can be declined."
      );
    await tx.execute({
      sql: "UPDATE reservations SET status='DECLINED',updated_at=? WHERE id=?",
      args: [Date.now(), reservationId]
    });
    await audit(tx, actor.id, "RESERVATION", reservationId, "RESERVATION_DECLINED", {
      reason: cleanReason
    });
    await notify(
      tx,
      reservation.requested_by_user_id,
      "RESERVATION_DECLINED",
      "Reservation declined",
      "The Board declined your equipment reservation." + (cleanReason ? ` Reason: ${cleanReason}` : ""),
      reservationId
    );
  });
  return getReservation(env, reservationId, true);
}
async function cancelReservation(env, actor, reservationId, isBoard = false) {
  await write(env, async (tx) => {
    const reservation = await one(tx, "SELECT status,pickup_at,requested_by_user_id FROM reservations WHERE id=?", [
      reservationId
    ]);
    if (!reservation) throw new DomainError(404, "NOT_FOUND", "Reservation not found.");
    if (!isBoard && reservation.requested_by_user_id !== actor.id)
      throw new DomainError(404, "NOT_FOUND", "Reservation not found.");
    if (!["PENDING", "APPROVED"].includes(reservation.status) || Number(reservation.pickup_at) <= Date.now()) {
      throw new DomainError(
        409,
        "RESERVATION_CONFLICT",
        "This reservation can no longer be cancelled."
      );
    }
    const borrowed = await one(
      tx,
      "SELECT COUNT(*) AS count FROM reservation_assets WHERE reservation_id=? AND state='BORROWED'",
      [reservationId]
    );
    if (Number(borrowed?.count ?? 0) > 0)
      throw new DomainError(
        409,
        "RESERVATION_CONFLICT",
        "A reservation with checked-out equipment cannot be cancelled."
      );
    await tx.execute({
      sql: "UPDATE reservation_assets SET state='RELEASED',updated_at=? WHERE reservation_id=? AND state='RESERVED'",
      args: [Date.now(), reservationId]
    });
    await tx.execute({
      sql: "UPDATE assets SET state='AVAILABLE',updated_at=? WHERE id IN (SELECT asset_id FROM reservation_assets WHERE reservation_id=? AND state='RELEASED') AND state='RESERVED'",
      args: [Date.now(), reservationId]
    });
    await tx.execute({
      sql: "UPDATE reservations SET status='CANCELLED',updated_at=? WHERE id=?",
      args: [Date.now(), reservationId]
    });
    await audit(tx, actor.id, "RESERVATION", reservationId, "RESERVATION_CANCELLED");
    await notify(
      tx,
      reservation.requested_by_user_id,
      "RESERVATION_CANCELLED",
      "Reservation cancelled",
      "Your equipment reservation was cancelled.",
      reservationId
    );
  });
  return getReservation(env, reservationId, isBoard);
}
async function forceDeleteReservation(env, actor, reservationId) {
  return await write(env, async (tx) => {
    const reservation = await one(tx, "SELECT id,status,requested_by_user_id FROM reservations WHERE id=?", [reservationId]);
    if (!reservation) throw new DomainError(404, "NOT_FOUND", "Reservation not found.");
    const handover = await one(
      tx,
      "SELECT COUNT(*) AS count FROM reservation_assets WHERE reservation_id=? AND (actual_pickup_at IS NOT NULL OR state IN ('BORROWED', 'RETURNED'))",
      [reservationId]
    );
    if (Number(handover?.count ?? 0) > 0) {
      throw new DomainError(
        409,
        "HANDOVER_EXISTS",
        "Cannot force-delete a reservation that has physical handover history."
      );
    }
    await tx.execute({
      sql: `UPDATE assets SET state='AVAILABLE', updated_at=?
            WHERE id IN (
              SELECT asset_id FROM reservation_assets
              WHERE reservation_id=? AND state='RESERVED'
            ) AND state='RESERVED'`,
      args: [Date.now(), reservationId]
    });
    await tx.execute({
      sql: "DELETE FROM reservation_assets WHERE reservation_id=?",
      args: [reservationId]
    });
    await tx.execute({
      sql: "DELETE FROM reservation_lines WHERE reservation_id=?",
      args: [reservationId]
    });
    await tx.execute({
      sql: "UPDATE notifications SET reservation_id=NULL WHERE reservation_id=?",
      args: [reservationId]
    });
    await tx.execute({
      sql: "DELETE FROM reservations WHERE id=?",
      args: [reservationId]
    });
    await audit(tx, actor.id, "RESERVATION", reservationId, "RESERVATION_FORCE_DELETED", {
      previousStatus: reservation.status
    });
    if (reservation.requested_by_user_id !== actor.id) {
      await notify(
        tx,
        reservation.requested_by_user_id,
        "RESERVATION_DELETED",
        "Reservation request removed",
        "Your equipment reservation request was removed by the Board.",
        null
      );
    }
    return { ok: true, id: reservationId };
  });
}
async function assignApprovedReservation(tx, actor, reservationId, pickupAt, returnAt, _assignments) {
  await checkQuantities(tx, reservationId, pickupAt, returnAt);
  await audit(tx, actor.id, "RESERVATION", reservationId, "RESERVATION_RESCHEDULED", {
    pickupAt,
    returnAt,
    allocation: "QUANTITY_ONLY"
  });
}
async function rescheduleReservation(env, actor, reservationId, pickupAt, returnAt, assignments) {
  validateWindow(pickupAt, returnAt);
  await write(env, async (tx) => {
    const reservation = await one(
      tx,
      "SELECT status,pickup_at FROM reservations WHERE id=?",
      [reservationId]
    );
    if (!reservation) throw new DomainError(404, "NOT_FOUND", "Reservation not found.");
    if (reservation.status !== "APPROVED")
      throw new DomainError(
        409,
        "RESERVATION_CONFLICT",
        "Only an approved reservation can be rescheduled."
      );
    if (Date.now() >= Number(reservation.pickup_at) + PICKUP_GRACE_MS)
      throw new DomainError(409, "PICKUP_EXPIRED", "The first pickup deadline has expired.");
    const pickedUp = await one(
      tx,
      "SELECT COUNT(*) AS count FROM reservation_assets WHERE reservation_id=? AND actual_pickup_at IS NOT NULL",
      [reservationId]
    );
    if (Number(pickedUp?.count ?? 0) > 0) {
      throw new DomainError(
        409,
        "RESERVATION_LOCKED",
        "Reservations cannot be rescheduled after equipment has been picked up."
      );
    }
    const borrowed = await one(
      tx,
      "SELECT COUNT(*) AS count FROM reservation_assets WHERE reservation_id=? AND state='BORROWED'",
      [reservationId]
    );
    if (Number(borrowed?.count ?? 0) > 0)
      throw new DomainError(
        409,
        "RESERVATION_CONFLICT",
        "Return checked-out equipment before changing the reservation time."
      );
    await tx.execute({
      sql: "DELETE FROM notifications WHERE reservation_id=? AND type='RETURN_DUE_SOON'",
      args: [reservationId]
    });
    await tx.execute({
      sql: "UPDATE reservation_assets SET state='RELEASED',updated_at=? WHERE reservation_id=? AND state='RESERVED'",
      args: [Date.now(), reservationId]
    });
    await tx.execute({
      sql: "UPDATE assets SET state='AVAILABLE',updated_at=? WHERE id IN (SELECT asset_id FROM reservation_assets WHERE reservation_id=? AND state='RELEASED') AND state='RESERVED'",
      args: [Date.now(), reservationId]
    });
    await tx.execute({
      sql: "UPDATE reservations SET pickup_at=?,return_at=?,updated_at=? WHERE id=?",
      args: [pickupAt, returnAt, Date.now(), reservationId]
    });
    await assignApprovedReservation(tx, actor, reservationId, pickupAt, returnAt, assignments);
    const requester = await one(
      tx,
      "SELECT requested_by_user_id FROM reservations WHERE id=?",
      [reservationId]
    );
    if (requester)
      await notify(
        tx,
        requester.requested_by_user_id,
        "RESERVATION_UPDATED",
        "Reservation time updated",
        "The Board updated your reservation window.",
        reservationId
      );
  });
  return getReservation(env, reservationId, true);
}
async function collectMaterial(tx, actor, reservationId, assetId, timestamp) {
  const reservation = await one(
    tx,
    "SELECT r.status,r.pickup_at,r.return_at,r.requested_by_user_id,CASE WHEN r.borrower_type='PERSON' THEN u.name ELSE ch.name END AS borrower_name FROM reservations r LEFT JOIN user u ON u.id=r.borrower_user_id LEFT JOIN chapters ch ON ch.id=r.chapter_id WHERE r.id=?",
    [reservationId]
  );
  if (!reservation) throw new DomainError(404, "NOT_FOUND", "Reservation not found.");
  if (reservation.status !== "APPROVED")
    throw new DomainError(
      409,
      "INVALID_CHECKOUT",
      "Only approved reservations can collect equipment."
    );
  if (timestamp < Number(reservation.pickup_at))
    throw new DomainError(409, "TOO_EARLY", "The pickup window has not started yet.");
  if (timestamp >= Number(reservation.return_at))
    throw new DomainError(409, "RESERVATION_EXPIRED", "The reservation window has expired.");
  const priorPickup = await one(
    tx,
    "SELECT COUNT(*) AS count FROM reservation_assets WHERE reservation_id=? AND actual_pickup_at IS NOT NULL",
    [reservationId]
  );
  if (!Number(priorPickup?.count) && timestamp >= Number(reservation.pickup_at) + PICKUP_GRACE_MS)
    throw new DomainError(409, "PICKUP_EXPIRED", "The first pickup deadline has expired.");
  const asset = await one(
    tx,
    "SELECT a.equipment_item_id,a.state,a.active,e.active AS equipment_active FROM assets a JOIN equipment_items e ON e.id=a.equipment_item_id WHERE a.id=?",
    [assetId]
  );
  if (!asset || !asset.active || !["AVAILABLE", "RESERVED"].includes(asset.state))
    throw new DomainError(409, "ASSET_UNAVAILABLE", "This material is not available for pickup.");
  const existing = await one(
    tx,
    "SELECT id FROM reservation_assets WHERE asset_id=? AND (state='BORROWED' OR (reservation_id=? AND actual_pickup_at IS NOT NULL))",
    [assetId, reservationId]
  );
  if (existing)
    throw new DomainError(409, "INVALID_CHECKOUT", "This material has already been collected.");
  const line = await one(
    tx,
    "SELECT l.id,l.quantity,(SELECT COUNT(*) FROM reservation_assets ra WHERE ra.reservation_line_id=l.id AND ra.actual_pickup_at IS NOT NULL) AS collected FROM reservation_lines l WHERE l.reservation_id=? AND l.equipment_item_id=?",
    [reservationId, asset.equipment_item_id]
  );
  if (!line)
    throw new DomainError(
      409,
      "WRONG_RESERVATION",
      "This equipment type is not part of this reservation."
    );
  if (Number(line.collected) >= Number(line.quantity))
    throw new DomainError(
      409,
      "QUANTITY_REACHED",
      "All requested units of this equipment type have been collected."
    );
  await tx.execute({
    sql: "INSERT INTO reservation_assets(id,reservation_id,reservation_line_id,asset_id,state,actual_pickup_at,checked_out_by_user_id,created_at,updated_at) VALUES(?,?,?,?,'BORROWED',?,?,?,?)",
    args: [
      id("reservation_asset"),
      reservationId,
      line.id,
      assetId,
      timestamp,
      actor.id,
      timestamp,
      timestamp
    ]
  });
  await tx.execute({
    sql: "UPDATE assets SET state='BORROWED',last_scan_at=?,updated_at=? WHERE id=?",
    args: [timestamp, timestamp, assetId]
  });
  await audit(tx, actor.id, "ASSET", assetId, "ASSET_CHECKED_OUT", { reservationId });
  return reservation;
}
async function handoverReservation(env, actor, reservationId, assetIds = []) {
  if (!assetIds.length || new Set(assetIds).size !== assetIds.length)
    throw new DomainError(400, "VALIDATION", "Select the material labels actually handed over.");
  return write(env, async (tx) => {
    const timestamp = Date.now();
    for (const assetId of assetIds)
      await collectMaterial(tx, actor, reservationId, assetId, timestamp);
    const reservation = await one(
      tx,
      "SELECT requested_by_user_id FROM reservations WHERE id=?",
      [reservationId]
    );
    await notify(
      tx,
      reservation.requested_by_user_id,
      "ASSET_CHECKED_OUT",
      "Equipment handed over",
      "Equipment collection has been recorded. Please return it by the reservation deadline.",
      reservationId
    );
    return { ok: true, handedOverCount: assetIds.length };
  });
}
async function recordHandover(env, actor, reservationId, operation, quantities, damage) {
  if (damage && operation !== "RETURN")
    throw new DomainError(400, "VALIDATION", "Damage is recorded when equipment comes back.");
  await write(env, async (tx) => {
    const reservation = await one(
      tx,
      "SELECT r.requested_by_user_id,u.name AS requester_name,r.return_at FROM reservations r JOIN user u ON u.id=r.requested_by_user_id WHERE r.id=?",
      [reservationId]
    );
    if (!reservation) throw new DomainError(404, "NOT_FOUND", "Reservation not found.");
    const lines = await rows(
      tx,
      `SELECT l.id,l.equipment_item_id,e.name,l.quantity,
        (SELECT COUNT(*) FROM reservation_assets ra WHERE ra.reservation_line_id=l.id AND ra.actual_pickup_at IS NOT NULL) AS collected,
        (SELECT COUNT(*) FROM reservation_assets ra WHERE ra.reservation_line_id=l.id AND ra.state='BORROWED') AS borrowed
       FROM reservation_lines l JOIN equipment_items e ON e.id=l.equipment_item_id
       WHERE l.reservation_id=? ORDER BY e.name`,
      [reservationId]
    );
    if (quantities && Object.keys(quantities).some((key) => !lines.some((line) => line.id === key)))
      throw new DomainError(400, "VALIDATION", "An item is not part of this reservation.");
    const timestamp = Date.now();
    const done = [];
    const left = [];
    const damagedUnits = [];
    for (const line of lines) {
      const outstanding = operation === "GIVE" ? Number(line.quantity) - Number(line.collected) : Number(line.borrowed);
      const count = quantities ? quantities[line.id] ?? 0 : outstanding;
      if (count > outstanding)
        throw new DomainError(
          409,
          "QUANTITY_REACHED",
          `Only ${outstanding} \xD7 ${line.name} can be recorded. Refresh and try again.`
        );
      if (count < outstanding) left.push(`${outstanding - count} \xD7 ${line.name}`);
      if (!count) continue;
      done.push(`${count} \xD7 ${line.name}`);
      if (operation === "GIVE") {
        const units = await rows(
          tx,
          `SELECT a.id FROM assets a
            WHERE a.equipment_item_id=? AND a.active=1 AND a.state IN ('AVAILABLE','RESERVED')
              AND NOT EXISTS (SELECT 1 FROM reservation_assets ra WHERE ra.asset_id=a.id
                AND (ra.state='BORROWED' OR ra.reservation_id=?))
            ORDER BY a.asset_code LIMIT ?`,
          [line.equipment_item_id, reservationId, count]
        );
        if (units.length < count)
          throw new DomainError(
            409,
            "ASSET_UNAVAILABLE",
            `Only ${units.length} \xD7 ${line.name} are in stock right now. Others may not have been returned yet.`
          );
        for (const unit of units)
          await collectMaterial(tx, actor, reservationId, unit.id, timestamp);
      } else {
        const out = await rows(
          tx,
          "SELECT ra.id,ra.asset_id,a.asset_code FROM reservation_assets ra JOIN assets a ON a.id=ra.asset_id WHERE ra.reservation_line_id=? AND ra.state='BORROWED' ORDER BY ra.id",
          [line.id]
        );
        const isDamaged = (unit) => Boolean(damage?.assetIds.includes(unit.asset_id));
        const units = [...out.filter(isDamaged), ...out.filter((unit) => !isDamaged(unit))].slice(
          0,
          count
        );
        for (const unit of units) {
          if (isDamaged(unit))
            damagedUnits.push({
              assetId: unit.asset_id,
              assetCode: unit.asset_code,
              equipmentItemId: line.equipment_item_id,
              name: line.name
            });
          await tx.execute({
            sql: "UPDATE reservation_assets SET state='RETURNED',actual_return_at=?,checked_in_by_user_id=?,updated_at=? WHERE id=? AND state='BORROWED'",
            args: [timestamp, actor.id, timestamp, unit.id]
          });
          await tx.execute({
            sql: "UPDATE assets SET state=?,last_scan_at=?,updated_at=? WHERE id=? AND state='BORROWED'",
            args: [
              isDamaged(unit) ? "OUT_OF_SERVICE" : "AVAILABLE",
              timestamp,
              timestamp,
              unit.asset_id
            ]
          });
          await audit(tx, actor.id, "ASSET", unit.asset_id, "ASSET_RETURNED", {
            reservationId,
            ...isDamaged(unit) ? { damaged: true } : {}
          });
        }
      }
    }
    if (!done.length)
      throw new DomainError(
        409,
        "NOTHING_TO_RECORD",
        operation === "GIVE" ? "There is nothing left to give for this reservation." : "There is nothing to return for this reservation."
      );
    if (damage) {
      if (damagedUnits.length !== new Set(damage.assetIds).size)
        throw new DomainError(
          409,
          "INVALID_RETURN",
          "A damaged item is not part of this return. Refresh and try again."
        );
      await reportDamage(
        tx,
        actor,
        reservationId,
        reservation.requester_name,
        damagedUnits,
        damage,
        timestamp
      );
    }
    if (operation === "RETURN") await finalizeReservationIfFinished(tx, reservationId, timestamp);
    await notify(
      tx,
      reservation.requested_by_user_id,
      operation === "GIVE" ? "ASSET_CHECKED_OUT" : "ASSET_RETURNED",
      operation === "GIVE" ? "Equipment handed over" : "Equipment returned",
      operation === "GIVE" ? `You received ${done.join(", ")}. Please return by ${shortTime(Number(reservation.return_at))}.` : `The Board received ${done.join(", ")}.` + (left.length ? ` Still to return: ${left.join(", ")}.` : " Everything is back, thank you.") + (damage ? ` Damage noted on ${damagedUnits.map((unit) => unit.name).join(", ")}: ${damage.note}` : ""),
      reservationId
    );
  });
  return getReservation(env, reservationId, true);
}
async function scanAsset(env, actor, qrToken, idempotencyKey, reservationId, operation) {
  if (!/^[a-f0-9]{64}$/i.test(qrToken))
    throw new DomainError(400, "INVALID_ASSET", "This QR code is not valid.");
  if (!/^[a-zA-Z0-9_-]{12,120}$/.test(idempotencyKey))
    throw new DomainError(400, "VALIDATION", "A valid scan operation key is required.");
  return write(env, async (tx) => {
    const replay = await one(
      tx,
      "SELECT response FROM idempotency_keys WHERE actor_id=? AND operation='ASSET_SCAN' AND key=?",
      [actor.id, idempotencyKey]
    );
    if (replay) return JSON.parse(replay.response);
    const asset = await one(
      tx,
      "SELECT a.id,a.asset_code,a.state,a.active,a.last_scan_at,a.equipment_item_id,e.name AS equipment_name FROM assets a INNER JOIN equipment_items e ON e.id=a.equipment_item_id WHERE a.qr_token=?",
      [qrToken]
    );
    if (!asset) throw new DomainError(404, "INVALID_ASSET", "No equipment matches this QR code.");
    if (reservationId && operation === "RETURNED") {
      const assignment = await one(
        tx,
        "SELECT id FROM reservation_assets WHERE reservation_id=? AND asset_id=? AND state='BORROWED'",
        [reservationId, asset.id]
      );
      if (!assignment)
        throw new DomainError(
          409,
          "INVALID_RETURN",
          "This material is not awaiting return for this reservation."
        );
    }
    if (operation === "CHECKED_OUT" && asset.state === "BORROWED")
      throw new DomainError(409, "INVALID_CHECKOUT", "This material is already borrowed.");
    if (!asset.active || asset.state === "RETIRED")
      throw new DomainError(409, "INVALID_ASSET", "This asset has been retired.");
    if (asset.state === "OUT_OF_SERVICE")
      throw new DomainError(409, "OUT_OF_SERVICE", "This asset is out of service.");
    const timestamp = Date.now();
    if (asset.last_scan_at !== null && timestamp - Number(asset.last_scan_at) < DUPLICATE_SCAN_WINDOW_MS) {
      throw new DomainError(
        409,
        "DUPLICATE_SCAN",
        "This QR was just processed. Wait a moment before scanning it again."
      );
    }
    let result;
    if (asset.state === "BORROWED") {
      const assignment = await one(
        tx,
        `SELECT ra.id,ra.reservation_id,r.return_at,r.requested_by_user_id,
                CASE WHEN r.borrower_type='PERSON' THEN bu.name ELSE ch.name END AS borrower_name
           FROM reservation_assets ra
           INNER JOIN reservations r ON r.id=ra.reservation_id
           LEFT JOIN user bu ON bu.id=r.borrower_user_id
           LEFT JOIN chapters ch ON ch.id=r.chapter_id
          WHERE ra.asset_id=? AND ra.state='BORROWED' ORDER BY ra.updated_at DESC LIMIT 1`,
        [asset.id]
      );
      if (!assignment)
        throw new DomainError(409, "ALREADY_RETURNED", "This asset has no active checkout.");
      await tx.execute({
        sql: "UPDATE reservation_assets SET state='RETURNED',actual_return_at=?,checked_in_by_user_id=?,updated_at=? WHERE id=? AND state='BORROWED'",
        args: [timestamp, actor.id, timestamp, assignment.id]
      });
      await tx.execute({
        sql: "UPDATE assets SET state='AVAILABLE',last_scan_at=?,updated_at=? WHERE id=?",
        args: [timestamp, timestamp, asset.id]
      });
      await finalizeReservationIfFinished(tx, assignment.reservation_id, timestamp);
      await audit(tx, actor.id, "ASSET", asset.id, "ASSET_RETURNED", {
        reservationId: assignment.reservation_id
      });
      await notify(
        tx,
        assignment.requested_by_user_id,
        "ASSET_RETURNED",
        "Equipment returned",
        `${asset.equipment_name} ${asset.asset_code} was returned.`,
        assignment.reservation_id
      );
      result = {
        operation: "RETURNED",
        assetName: asset.equipment_name,
        assetCode: asset.asset_code,
        reservationId: assignment.reservation_id
      };
    } else {
      if (operation === "RETURNED") {
        throw new DomainError(409, "ALREADY_RETURNED", "This asset has no active checkout.");
      }
      let targetReservationId = reservationId;
      if (!targetReservationId) {
        const eligible = await rows(
          tx,
          `SELECT r.id, r.pickup_at, r.return_at, l.quantity,
                  (SELECT COUNT(*) FROM reservation_assets ra WHERE ra.reservation_line_id=l.id AND ra.actual_pickup_at IS NOT NULL) AS collected,
                  CASE WHEN r.borrower_type='PERSON' THEN bu.name ELSE ch.name END AS borrower_name,
                  ch.name AS chapter_name
             FROM reservations r
             JOIN reservation_lines l ON l.reservation_id=r.id
             LEFT JOIN user bu ON bu.id=r.borrower_user_id
             LEFT JOIN chapters ch ON ch.id=r.chapter_id
            WHERE r.status='APPROVED'
              AND r.pickup_at <= ? AND ? < r.return_at
              AND l.equipment_item_id = ?`,
          [timestamp, timestamp, asset.equipment_item_id]
        );
        const needed = eligible.filter((r) => Number(r.collected) < Number(r.quantity));
        if (needed.length === 0) {
          throw new DomainError(
            409,
            "NO_ELIGIBLE_RESERVATION",
            "No approved reservation is currently awaiting this equipment."
          );
        }
        if (needed.length > 1) {
          return {
            code: "RESERVATION_SELECTION_REQUIRED",
            assetName: asset.equipment_name,
            assetCode: asset.asset_code,
            reservations: needed.map((r) => ({
              id: r.id,
              borrowerName: r.borrower_name,
              chapterName: r.chapter_name,
              pickupAt: new Date(Number(r.pickup_at)).toISOString(),
              returnAt: new Date(Number(r.return_at)).toISOString(),
              quantity: Number(r.quantity),
              uncollectedCount: Number(r.quantity) - Number(r.collected)
            }))
          };
        }
        targetReservationId = needed[0].id;
      }
      const collected = await collectMaterial(tx, actor, targetReservationId, asset.id, timestamp);
      const activeAssignment = { ...collected, reservation_id: targetReservationId };
      await notify(
        tx,
        activeAssignment.requested_by_user_id,
        "ASSET_CHECKED_OUT",
        "Equipment checked out",
        `${asset.equipment_name} ${asset.asset_code} was checked out.`,
        activeAssignment.reservation_id
      );
      result = {
        operation: "CHECKED_OUT",
        assetName: asset.equipment_name,
        assetCode: asset.asset_code,
        reservationId: targetReservationId,
        borrowerName: activeAssignment.borrower_name,
        returnAt: new Date(Number(activeAssignment.return_at)).toISOString()
      };
    }
    await tx.execute({
      sql: "INSERT INTO idempotency_keys(actor_id,operation,key,response,created_at) VALUES(?,'ASSET_SCAN',?,?,?)",
      args: [actor.id, idempotencyKey, JSON.stringify(result), timestamp]
    });
    return result;
  });
}
function tunisDayRange(timestamp = Date.now()) {
  const localStart = DateTime2.fromMillis(timestamp, { zone: DISPLAY_TIME_ZONE }).startOf("day");
  return {
    start: localStart.toUTC().toMillis(),
    end: localStart.plus({ days: 1 }).toUTC().toMillis()
  };
}
async function boardDashboard(env) {
  const now = Date.now();
  const { start, end } = tunisDayRange(now);
  const [pickups, returns, borrowed, overdue, nextPickups, nextReturns] = await Promise.all([
    one(
      env.CLIENT,
      "SELECT COUNT(DISTINCT r.id) AS count FROM reservations r WHERE r.status='APPROVED' AND r.pickup_at>=? AND r.pickup_at<?",
      [start, end]
    ),
    one(
      env.CLIENT,
      "SELECT COUNT(DISTINCT r.id) AS count FROM reservations r JOIN reservation_assets ra ON ra.reservation_id=r.id WHERE ra.state='BORROWED' AND r.return_at>=? AND r.return_at<?",
      [start, end]
    ),
    one(
      env.CLIENT,
      "SELECT COUNT(*) AS count FROM assets WHERE state='BORROWED' AND active=1"
    ),
    one(
      env.CLIENT,
      "SELECT COUNT(DISTINCT ra.asset_id) AS count FROM reservation_assets ra JOIN reservations r ON r.id=ra.reservation_id WHERE ra.state='BORROWED' AND r.return_at<?",
      [now]
    ),
    rows(
      env.CLIENT,
      "SELECT id FROM reservations WHERE status='APPROVED' AND pickup_at>=? ORDER BY pickup_at LIMIT 5",
      [now]
    ),
    rows(
      env.CLIENT,
      "SELECT DISTINCT r.id FROM reservations r JOIN reservation_assets ra ON ra.reservation_id=r.id WHERE ra.state='BORROWED' AND r.return_at>=? ORDER BY r.return_at LIMIT 5",
      [now]
    )
  ]);
  return {
    pickupsToday: Number(pickups?.count ?? 0),
    returnsToday: Number(returns?.count ?? 0),
    currentlyBorrowed: Number(borrowed?.count ?? 0),
    overdue: Number(overdue?.count ?? 0),
    nextPickups: await getReservations(
      env,
      nextPickups.map(({ id: id2 }) => id2),
      true
    ),
    nextReturns: await getReservations(
      env,
      nextReturns.map(({ id: id2 }) => id2),
      true
    )
  };
}
async function calendarEvents(env, start, end, filters = {}) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end || end - start > 93 * 864e5) {
    throw new DomainError(400, "INVALID_TIME_RANGE", "Choose a calendar range under 93 days.");
  }
  const ids = await rows(
    env.CLIENT,
    `SELECT DISTINCT r.id FROM reservations r
       LEFT JOIN reservation_assets ra ON ra.reservation_id=r.id
      WHERE ((r.status IN ('APPROVED', 'COMPLETED') AND r.pickup_at < ? AND ? < r.return_at) OR ra.state='BORROWED')
      ORDER BY r.pickup_at`,
    [end, start]
  );
  const reservations2 = await getReservations(
    env,
    ids.map(({ id: id2 }) => id2),
    true
  );
  return reservations2.filter((reservation) => Boolean(reservation)).flatMap(
    (reservation) => reservation.items.filter(
      (item) => !filters.equipmentItemId || item.equipmentItemId === filters.equipmentItemId
    ).filter(() => !filters.borrower || reservation.borrower.id === filters.borrower).filter(
      () => !filters.status || reservation.derivedStatus === filters.status || reservation.status === filters.status
    ).map((item) => ({
      id: `${reservation.id}:${item.lineId}`,
      reservationId: reservation.id,
      lineId: item.lineId,
      assetId: item.lineId,
      title: `${item.quantity}\xD7 ${item.name} \xB7 ${reservation.borrower.name}`,
      equipmentName: item.name,
      assetCode: `${item.quantity} units`,
      quantity: item.quantity,
      borrowerName: reservation.borrower.name,
      requesterName: reservation.requestedBy.name,
      start: reservation.pickupAt,
      end: reservation.returnAt,
      status: reservation.derivedStatus
    }))
  );
}
async function listBoardAudit(env, options = {}) {
  const { offset, limit: limit2 } = pagination(options.offset, options.limit);
  return rows(
    env.CLIENT,
    `SELECT a.id,a.entity_type AS entityType,a.entity_id AS entityId,a.action,a.created_at AS createdAt,
            a.data,CASE WHEN a.actor_type='SYSTEM' THEN 'System \xB7 ' || a.actor_id ELSE u.name END AS actorName
       FROM audit_events a LEFT JOIN user u ON u.id=a.actor_user_id
      ORDER BY a.created_at DESC,a.id LIMIT ? OFFSET ?`,
    [limit2, offset]
  );
}
function createQrToken() {
  return opaqueToken();
}
function randomId(prefix) {
  return id(prefix);
}
async function runReservationMaintenance(env, now = Date.now()) {
  const deadline = Date.now() + 2e4;
  const expiredReservations = await expireUncollectedReservations(env, now, deadline);
  if (Date.now() < deadline) await reconcileExpiredReservations(env, now, deadline);
  const reminders = Date.now() < deadline ? await refreshAllReturnNotifications(env, now, deadline) : { notificationsCreated: 0 };
  const pushResults = Date.now() < deadline ? await deliverPushNotifications(env, now) : { sent: 0 };
  const emailResults = Date.now() < deadline ? await deliverNotificationEmails(env, now, deadline) : { sent: 0 };
  if (Date.now() < deadline)
    await write(env, async (tx) => {
      await tx.execute({
        sql: "DELETE FROM rate_limit_buckets WHERE key_hash IN (SELECT key_hash FROM rate_limit_buckets WHERE window_start<? LIMIT 500)",
        args: [now - 24 * 60 * 6e4]
      });
      await tx.execute({ sql: "DELETE FROM session WHERE expiresAt<?", args: [now] });
      await tx.execute({ sql: "DELETE FROM verification WHERE expiresAt<?", args: [now] });
      await tx.execute({
        sql: "DELETE FROM idempotency_keys WHERE rowid IN (SELECT rowid FROM idempotency_keys WHERE created_at<? LIMIT 500)",
        args: [now - 7 * 24 * 60 * 6e4]
      });
      await tx.execute({
        sql: "DELETE FROM notifications WHERE id IN (SELECT n.id FROM notifications n LEFT JOIN notification_emails ne ON ne.notification_id=n.id WHERE n.created_at<? AND (ne.status IS NULL OR ne.status IN ('SENT','SKIPPED')) LIMIT 500)",
        args: [now - 90 * 24 * 60 * 6e4]
      });
    });
  return {
    expiredReservations,
    remindersCreated: reminders.notificationsCreated,
    emailsSent: emailResults.sent,
    pushesSent: pushResults.sent
  };
}

// src/worker/damage.ts
var MAX_PHOTO_BYTES = 500 * 1024;
var MAX_PHOTO_TEXT = Math.ceil(MAX_PHOTO_BYTES / 3) * 4;
function decodePhoto(text2) {
  const bytes = Buffer.from(text2, "base64");
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (!jpeg || bytes.length > MAX_PHOTO_BYTES)
    throw new DomainError(400, "INVALID_PHOTO", "This photo cannot be used. Take another one.");
  return new Uint8Array(bytes);
}
async function reportDamage(tx, actor, reservationId, borrowerName, units, damage, now) {
  let photoId = null;
  if (damage.photo) {
    photoId = randomId("photo");
    await tx.execute({
      sql: "INSERT INTO damage_photos(id,data,created_at) VALUES(?,?,?)",
      args: [photoId, decodePhoto(damage.photo), now]
    });
  }
  for (const unit of units)
    await tx.execute({
      sql: "INSERT INTO damage_reports(id,asset_id,reservation_id,reported_by_user_id,note,photo_id,created_at) VALUES(?,?,?,?,?,?,?)",
      args: [randomId("damage"), unit.assetId, reservationId, actor.id, damage.note, photoId, now]
    });
  const short = [];
  for (const [equipmentItemId, name] of new Map(units.map((u) => [u.equipmentItemId, u.name]))) {
    const { capacity, demand } = await capacityAndDemand(tx, equipmentItemId);
    if (capacity < demand) short.push(name);
  }
  await notifyBoard(
    tx,
    "DAMAGE_REPORTED",
    "Equipment returned damaged",
    `${units.map((unit) => `${unit.name} ${unit.assetCode}`).join(", ")} came back damaged from ${borrowerName}: ${damage.note}` + (short.length ? ` Approved reservations may now be missing ${short.join(", ")}. Please check the calendar.` : ""),
    reservationId
  );
}
function resolveDamage(tx, assetId, actorId) {
  return tx.execute({
    sql: "UPDATE damage_reports SET resolved_at=?,resolved_by_user_id=? WHERE asset_id=? AND resolved_at IS NULL",
    args: [Date.now(), actorId, assetId]
  });
}
async function openDamage(env) {
  const reports = await rows(
    env.CLIENT,
    `SELECT d.id,d.asset_id,d.note,d.photo_id,d.created_at,u.name AS borrower_name
       FROM damage_reports d JOIN reservations r ON r.id=d.reservation_id
       JOIN user u ON u.id=r.requested_by_user_id
      WHERE d.resolved_at IS NULL ORDER BY d.created_at`
  );
  return new Map(
    reports.map((report) => [
      report.asset_id,
      {
        id: report.id,
        note: report.note,
        hasPhoto: Boolean(report.photo_id),
        reportedAt: new Date(Number(report.created_at)).toISOString(),
        borrowerName: report.borrower_name
      }
    ])
  );
}
async function damagePhoto(env, reportId) {
  const photo = await one(
    env.CLIENT,
    "SELECT p.data FROM damage_reports d JOIN damage_photos p ON p.id=d.photo_id WHERE d.id=?",
    [reportId]
  );
  if (!photo) throw new DomainError(404, "NOT_FOUND", "Photo not found.");
  return photo.data;
}

// src/worker/identity.ts
import { createMiddleware } from "hono/factory";

// src/worker/session.ts
import { randomBytes } from "node:crypto";
var DAY3 = 864e5;
var LIFETIME = {
  USER: 30 * DAY3,
  BOARD: 7 * DAY3,
  SUPERADMIN: 7 * DAY3
};
var COOKIE = "better-auth.session_token";
var isHttps = (c) => c.req.url.startsWith("https:");
var cookieName = (c) => isHttps(c) ? `__Secure-${COOKIE}` : COOKIE;
function setCookie(c, name, value, maxAge) {
  c.header(
    "Set-Cookie",
    `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(c) ? "; Secure" : ""}`,
    { append: true }
  );
}
function readCookie(c, name) {
  const cookie = (c.req.header("Cookie") ?? "").split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return cookie ? verifyCookieValue(cookie.slice(name.length + 1), c.env.BETTER_AUTH_SECRET) : null;
}
var sessionToken = (c) => readCookie(c, cookieName(c));
var DEVICE_COOKIE = "sb-staff-device";
var deviceValue = (email2, id2) => `${id2}:${email2}`;
function rememberStaffDevice(c, email2) {
  const id2 = knownStaffDevice(c, email2) ?? randomBytes(16).toString("hex");
  const value = signCookieValue(deviceValue(email2, id2), c.env.BETTER_AUTH_SECRET);
  setCookie(c, DEVICE_COOKIE, value, 180 * DAY3 / 1e3);
}
function knownStaffDevice(c, email2) {
  const value = readCookie(c, DEVICE_COOKIE);
  const id2 = value?.slice(0, value.indexOf(":"));
  return id2?.length === 32 && value === deviceValue(email2, id2) ? id2 : null;
}
async function startSession(c, user) {
  const token = randomBytes(32).toString("hex");
  const now = Date.now();
  const lifetime = LIFETIME[user.role];
  await c.env.CLIENT.execute({
    sql: "INSERT INTO session(id,expiresAt,token,createdAt,updatedAt,ipAddress,userAgent,userId) VALUES(?,?,?,?,?,?,?,?)",
    args: [
      `sess_${crypto.randomUUID()}`,
      now + lifetime,
      token,
      now,
      now,
      clientIp(c),
      c.req.header("User-Agent")?.slice(0, 300) ?? null,
      user.id
    ]
  });
  setCookie(c, cookieName(c), signCookieValue(token, c.env.BETTER_AUTH_SECRET), lifetime / 1e3);
}
async function endSessions(c) {
  const token = sessionToken(c);
  if (token)
    await c.env.CLIENT.execute({
      sql: "DELETE FROM session WHERE userId=(SELECT userId FROM session WHERE token=?)",
      args: [token]
    });
  setCookie(c, cookieName(c), "", 0);
}
async function resolveIdentity(c) {
  const token = sessionToken(c);
  if (!token) return null;
  const { rows: rows2 } = await c.env.CLIENT.execute({
    sql: `SELECT u.id,u.name,u.email,u.role FROM session s JOIN user u ON u.id=s.userId
           WHERE s.token=? AND s.expiresAt>? AND u.disabled_at IS NULL`,
    args: [token, Date.now()]
  });
  const user = rows2[0];
  if (!user || !(String(user.role) in LIFETIME)) return null;
  return {
    id: String(user.id),
    name: String(user.name),
    email: String(user.email),
    role: user.role
  };
}

// src/worker/identity.ts
var allow = (message2, accepts) => createMiddleware(async (c, next) => {
  const actor = c.get("actor") ?? await resolveIdentity(c);
  if (!actor) return jsonError(c, 401, "UNAUTHENTICATED", "Sign in to continue.");
  if (!accepts(actor)) return jsonError(c, 403, "FORBIDDEN", message2);
  c.set("actor", actor);
  await next();
});
var requireAccount = allow("", () => true);
var requireUser = allow("A user account is required.", ({ role }) => role === "USER");
var requireBoard = allow("Board access is required.", ({ role }) => role !== "USER");
var requireSuperadmin = allow(
  "Superadmin access is required.",
  ({ role }) => role === "SUPERADMIN"
);

// src/worker/routes/auth.ts
import { Hono } from "hono";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { z as z2 } from "zod";

// src/worker/sign-in-code.ts
var CODE_LIFETIME_MS = 10 * 6e4;
var MAX_ATTEMPTS2 = 5;
var identifier = (email2, purpose) => `${purpose}-code:${email2}`;
var hashSignInCode = (email2, code2, secret, purpose = "borrower") => makeCookieSignature(`${identifier(email2, purpose)}:${code2}`, secret);
var canEmailCodes = (env) => Boolean(env.BREVO_API_KEY && env.BREVO_SENDER_EMAIL);
function createCode() {
  const limit2 = 4294e6;
  let value;
  do
    value = crypto.getRandomValues(new Uint32Array(1))[0];
  while (value >= limit2);
  return String(value % 1e6).padStart(6, "0");
}
async function requestSignInCode(env, email2, purpose = "borrower") {
  const local = env.ENVIRONMENT === "development" || env.ENVIRONMENT === "test";
  const canEmail = canEmailCodes(env);
  const key = identifier(email2, purpose);
  if (!canEmail && !local)
    throw new DomainError(
      503,
      "EMAIL_NOT_CONFIGURED",
      "Sign-in emails are not available right now. Please contact the Board."
    );
  if (await isRateLimited(env, key, 5, 15 * 6e4) || await isRateLimited(env, `${key}:day`, 20, 24 * 60 * 6e4))
    throw new DomainError(
      429,
      "RATE_LIMITED",
      "Too many codes were requested for this email. Please try again later."
    );
  const code2 = createCode();
  const hash = hashSignInCode(email2, code2, env.BETTER_AUTH_SECRET, purpose);
  const now = Date.now();
  await write(env, async (tx) => {
    await tx.execute({
      sql: "DELETE FROM verification WHERE identifier=? OR expiresAt<?",
      args: [key, now]
    });
    await tx.execute({
      sql: "INSERT INTO verification(id,identifier,value,expiresAt,createdAt,updatedAt) VALUES(?,?,?,?,?,?)",
      args: [
        crypto.randomUUID(),
        key,
        JSON.stringify({ hash, attempts: 0 }),
        now + CODE_LIFETIME_MS,
        now,
        now
      ]
    });
  });
  if (!canEmail) {
    console.log(`Local sign-in code for ${email2}: ${code2}`);
    return;
  }
  try {
    await sendEmail(
      env,
      email2,
      `${code2} is your IEEE INSAT SB sign-in code`,
      `<p>Your sign-in code is <strong>${code2}</strong>.</p><p>It works once and expires in 10 minutes. If you did not request it, you can ignore this email.</p>`
    );
  } catch {
    throw new DomainError(
      502,
      "EMAIL_FAILED",
      "We could not send the code. Please try again in a moment."
    );
  }
}
async function verifySignInCode(env, email2, code2, { keep = false, purpose = "borrower" } = {}) {
  const hash = hashSignInCode(email2, code2.trim(), env.BETTER_AUTH_SECRET, purpose);
  const valid = await write(env, async (tx) => {
    const record = await one(
      tx,
      "SELECT id,value FROM verification WHERE identifier=? AND expiresAt>?",
      [identifier(email2, purpose), Date.now()]
    );
    if (!record) return false;
    const stored = JSON.parse(record.value);
    const matches = safeEqual(stored.hash, hash);
    if (matches && keep) return true;
    if (matches || stored.attempts + 1 >= MAX_ATTEMPTS2)
      await tx.execute({ sql: "DELETE FROM verification WHERE id=?", args: [record.id] });
    else
      await tx.execute({
        sql: "UPDATE verification SET value=?,updatedAt=? WHERE id=?",
        args: [
          JSON.stringify({ hash: stored.hash, attempts: stored.attempts + 1 }),
          Date.now(),
          record.id
        ]
      });
    return matches;
  });
  if (!valid)
    throw new DomainError(
      400,
      "INVALID_CODE",
      "This code is wrong or has expired. Check it or request a new one."
    );
}

// src/worker/validation.ts
import { z } from "zod";
var isoTime = z.string().refine(
  (value) => /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)),
  "Use an ISO timestamp with an explicit timezone."
);
var selectionItems = z.array(
  z.object({
    equipmentItemId: z.string().min(1),
    quantity: z.number().int().positive().max(100)
  })
).min(1).max(40);
async function readBody(request, schema2, message2) {
  const parsed = schema2.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new DomainError(400, "VALIDATION", message2);
  return parsed.data;
}
function intervalFromQuery(params) {
  const pickup = params.get("pickupAt");
  const returns = params.get("returnAt");
  if (!pickup && !returns) return { pickupAt: Date.now(), returnAt: Date.now() + 60 * 6e4 };
  if (!isoTime.safeParse(pickup).success || !isoTime.safeParse(returns).success)
    throw new DomainError(400, "INVALID_TIME_RANGE", "Choose a valid pickup and return time.");
  const pickupAt = Date.parse(pickup);
  const returnAt = Date.parse(returns);
  if (pickupAt >= returnAt)
    throw new DomainError(
      400,
      "INVALID_TIME_RANGE",
      "Choose a pickup time before the return time."
    );
  return { pickupAt, returnAt };
}

// src/worker/routes/auth.ts
var HOUR = 60 * 6e4;
var email = z2.string().trim().toLowerCase().max(320).regex(/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/);
var code = z2.string().trim().max(12).optional();
var findAccount = (env, address) => one(
  env.CLIENT,
  "SELECT id,name,email,phone,membership,role,disabled_at FROM user WHERE email=?",
  [address]
);
var publicAccount = ({ id: id2, name, email: email2, role }) => ({ id: id2, name, email: email2, role });
async function limit(env, rules) {
  const results = await Promise.all(
    rules.map(([key, max, windowMs]) => isRateLimited(env, key, max, windowMs))
  );
  if (results.some(Boolean))
    throw new DomainError(429, "RATE_LIMITED", "Too many sign-in attempts. Try again shortly.");
}
var decoy;
async function passwordMatches(env, address, password) {
  const account = await one(
    env.CLIENT,
    "SELECT a.password FROM account a JOIN user u ON u.id=a.userId WHERE u.email=? AND a.providerId='credential'",
    [address]
  );
  const hash = account?.password ?? await (decoy ??= hashPassword(crypto.randomUUID()));
  return await verifyPassword({ hash, password }) && Boolean(account?.password);
}
var staffCodeNeeded = (env) => !env.STAFF_CODE_OFF && (env.ENVIRONMENT !== "development" || canEmailCodes(env));
var authRoutes = new Hono();
authRoutes.get("/api/v1/me", async (c) => c.json({ user: await resolveIdentity(c) }));
authRoutes.post("/api/v1/auth/borrower", async (c) => {
  const body = await readBody(
    c.req,
    z2.object({
      email,
      name: z2.string().trim().min(2).max(120).optional(),
      phone: z2.string().trim().max(50).optional(),
      membership: z2.enum(["IEEE", "EXTERNAL"]).optional().catch(void 0),
      code
    }),
    "Check your name, email and phone number."
  );
  await limit(c.env, [[`borrower:${clientIp(c)}`, c.env.AUTH_RATE_LIMIT_PER_MINUTE * 3]]);
  if (body.code === void 0) {
    await limit(c.env, [
      [`codes:${clientIp(c)}`, 60, HOUR],
      [`codes-day:${clientIp(c)}`, 150, 24 * HOUR]
    ]);
    await requestSignInCode(c.env, body.email);
    return c.json({ codeRequired: true });
  }
  const existing = await findAccount(c.env, body.email);
  const profileRequired = !existing && !body.name;
  const phoneInvalid = !existing && !isPhoneNumber(body.phone ?? "");
  await verifySignInCode(c.env, body.email, body.code, { keep: profileRequired || phoneInvalid });
  if (existing && existing.role !== "USER")
    throw new DomainError(
      403,
      "PRIVILEGED_ACCOUNT",
      "This is a Board account. Use the Board staff sign-in."
    );
  if (existing?.disabled_at)
    throw new DomainError(403, "ACCOUNT_DISABLED", "Your account access has been disabled.");
  if (profileRequired) return c.json({ profileRequired: true });
  if (phoneInvalid)
    throw new DomainError(400, "VALIDATION", "Enter a phone number with at least 8 digits.");
  const now = Date.now();
  const user = {
    id: existing?.id ?? crypto.randomUUID(),
    name: body.name ?? existing.name,
    email: body.email,
    phone: body.phone || (existing?.phone ?? null),
    membership: body.membership ?? existing?.membership ?? null,
    // Sign-up only ever makes borrowers. Board accounts are created by a superadmin.
    role: "USER",
    disabled_at: null
  };
  await c.env.CLIENT.execute(
    existing ? {
      sql: "UPDATE user SET name=?,phone=?,membership=?,updatedAt=? WHERE id=?",
      args: [user.name, user.phone, user.membership, now, user.id]
    } : {
      sql: "INSERT INTO user(name,phone,membership,updatedAt,id,email,emailVerified,role,createdAt) VALUES(?,?,?,?,?,?,1,'USER',?)",
      args: [user.name, user.phone, user.membership, now, user.id, user.email, now]
    }
  );
  await startSession(c, user);
  return c.json({ ok: true, created: !existing, user: publicAccount(user) });
});
authRoutes.post("/api/v1/auth/board-login", async (c) => {
  const body = await readBody(
    c.req,
    z2.object({ email, password: z2.string().min(1).max(128), code }),
    "Staff email and password are required."
  );
  const perMinute = c.env.AUTH_RATE_LIMIT_PER_MINUTE;
  const device = knownStaffDevice(c, body.email);
  const who = device ? `device:${device}` : body.email;
  await limit(c.env, [
    ...device ? [] : [[`auth:${clientIp(c)}`, perMinute]],
    [`auth-account:${who}`, perMinute],
    [`auth-account-hour:${who}`, perMinute * 6, HOUR]
  ]);
  if (!await passwordMatches(c.env, body.email, body.password))
    throw new DomainError(401, "UNAUTHENTICATED", "Invalid email or password.");
  const user = await findAccount(c.env, body.email);
  if (user.role === "USER" || user.disabled_at)
    throw new DomainError(403, "FORBIDDEN", "This account does not have Board staff access.");
  if (staffCodeNeeded(c.env)) {
    if (body.code === void 0) {
      await requestSignInCode(c.env, body.email, "staff");
      return c.json({ codeRequired: true });
    }
    await verifySignInCode(c.env, body.email, body.code, { purpose: "staff" });
  }
  await startSession(c, user);
  rememberStaffDevice(c, user.email);
  await recordStaffSignIn(c, user.id);
  return c.json({ ok: true, user: publicAccount(user) });
});
var recordStaffSignIn = (c, userId) => write(c.env, (tx) => audit(tx, userId, "USER", userId, "STAFF_SIGNED_IN"));
authRoutes.post("/api/v1/auth/sign-out", async (c) => {
  await endSessions(c);
  return c.json({ ok: true });
});

// src/worker/routes/board-reservations.ts
import { Hono as Hono2 } from "hono";
import { z as z3 } from "zod";
import { and, eq } from "drizzle-orm";

// src/worker/database.ts
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";

// src/worker/schema.ts
var schema_exports = {};
__export(schema_exports, {
  assets: () => assets,
  auditEvents: () => auditEvents,
  authAccounts: () => authAccounts,
  authRateLimits: () => authRateLimits,
  authSchema: () => authSchema,
  authSessions: () => authSessions,
  authUsers: () => authUsers,
  authVerifications: () => authVerifications,
  chapters: () => chapters,
  damagePhotos: () => damagePhotos,
  damageReports: () => damageReports,
  equipmentItems: () => equipmentItems,
  extensionRequests: () => extensionRequests,
  idempotencyKeys: () => idempotencyKeys,
  kitItems: () => kitItems,
  kits: () => kits,
  notificationEmails: () => notificationEmails,
  notificationPushes: () => notificationPushes,
  notifications: () => notifications,
  pushSubscriptions: () => pushSubscriptions,
  rateLimitBuckets: () => rateLimitBuckets,
  reservationAssets: () => reservationAssets,
  reservationLines: () => reservationLines,
  reservations: () => reservations,
  schema: () => schema
});
import { sql } from "drizzle-orm";
import {
  blob,
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex
} from "drizzle-orm/sqlite-core";
var authUsers = sqliteTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    disabledAt: integer("disabled_at"),
    membership: text("membership", { enum: ["IEEE", "EXTERNAL"] }),
    emailVerified: integer("emailVerified", { mode: "boolean" }).notNull().default(false),
    image: text("image"),
    role: text("role", { enum: ["USER", "BOARD", "SUPERADMIN"] }).notNull().default("USER"),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updatedAt", { mode: "timestamp_ms" }).notNull()
  },
  (table) => [uniqueIndex("user_email").on(table.email), index("user_role").on(table.role)]
);
var authSessions = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expiresAt", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull(),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updatedAt", { mode: "timestamp_ms" }).notNull(),
    ipAddress: text("ipAddress"),
    userAgent: text("userAgent"),
    userId: text("userId").notNull().references(() => authUsers.id, { onDelete: "cascade" })
  },
  (table) => [
    uniqueIndex("session_token").on(table.token),
    index("session_user_id").on(table.userId)
  ]
);
var authAccounts = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("accountId").notNull(),
    providerId: text("providerId").notNull(),
    userId: text("userId").notNull().references(() => authUsers.id, { onDelete: "cascade" }),
    accessToken: text("accessToken"),
    refreshToken: text("refreshToken"),
    idToken: text("idToken"),
    accessTokenExpiresAt: integer("accessTokenExpiresAt", { mode: "timestamp_ms" }),
    refreshTokenExpiresAt: integer("refreshTokenExpiresAt", { mode: "timestamp_ms" }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updatedAt", { mode: "timestamp_ms" }).notNull()
  },
  (table) => [
    index("account_user_id").on(table.userId),
    uniqueIndex("account_provider_user").on(table.userId, table.providerId)
  ]
);
var authVerifications = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expiresAt", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }),
    updatedAt: integer("updatedAt", { mode: "timestamp_ms" })
  },
  (table) => [index("verification_identifier").on(table.identifier)]
);
var authRateLimits = sqliteTable(
  "rateLimit",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull(),
    count: integer("count").notNull(),
    lastRequest: integer("lastRequest").notNull()
  },
  (table) => [uniqueIndex("rate_limit_key").on(table.key)]
);
var chapters = sqliteTable(
  "chapters",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    shortCode: text("short_code").notNull(),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull()
  },
  (table) => [
    uniqueIndex("chapters_name").on(table.name),
    uniqueIndex("chapters_short_code").on(table.shortCode)
  ]
);
var equipmentItems = sqliteTable(
  "equipment_items",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    category: text("category").notNull(),
    imageUrl: text("image_url"),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull()
  },
  (table) => [index("equipment_active_name").on(table.active, table.name)]
);
var assets = sqliteTable(
  "assets",
  {
    id: text("id").primaryKey(),
    equipmentItemId: text("equipment_item_id").notNull().references(() => equipmentItems.id, { onDelete: "restrict" }),
    assetCode: text("asset_code").notNull(),
    qrToken: text("qr_token").notNull(),
    serialNumber: text("serial_number"),
    state: text("state", {
      enum: ["AVAILABLE", "RESERVED", "BORROWED", "OUT_OF_SERVICE", "RETIRED"]
    }).notNull().default("AVAILABLE"),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    lastScanAt: integer("last_scan_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull()
  },
  (table) => [
    uniqueIndex("assets_code").on(table.assetCode),
    uniqueIndex("assets_qr_token").on(table.qrToken),
    uniqueIndex("assets_serial_number").on(table.serialNumber),
    index("assets_item_state").on(table.equipmentItemId, table.state, table.active)
  ]
);
var reservations = sqliteTable(
  "reservations",
  {
    id: text("id").primaryKey(),
    requestedByUserId: text("requested_by_user_id").notNull().references(() => authUsers.id, { onDelete: "restrict" }),
    borrowerType: text("borrower_type", { enum: ["PERSON", "CHAPTER"] }).notNull(),
    borrowerUserId: text("borrower_user_id").references(() => authUsers.id, {
      onDelete: "restrict"
    }),
    chapterId: text("chapter_id").references(() => chapters.id, { onDelete: "restrict" }),
    pickupAt: integer("pickup_at").notNull(),
    returnAt: integer("return_at").notNull(),
    note: text("note"),
    pickupClosedAt: integer("pickup_closed_at"),
    status: text("status", {
      enum: ["PENDING", "APPROVED", "DECLINED", "CANCELLED", "COMPLETED"]
    }).notNull().default("PENDING"),
    approvedByUserId: text("approved_by_user_id").references(() => authUsers.id, {
      onDelete: "set null"
    }),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull()
  },
  (table) => [
    index("reservations_pickup").on(table.pickupAt),
    index("reservations_return").on(table.returnAt),
    index("reservations_status").on(table.status),
    index("reservations_requester_created").on(table.requestedByUserId, table.createdAt),
    check("reservation_time_range", sql`${table.pickupAt} < ${table.returnAt}`),
    check(
      "reservation_borrower_party",
      sql`(${table.borrowerType} = 'PERSON' AND ${table.borrowerUserId} IS NOT NULL AND ${table.chapterId} IS NULL) OR (${table.borrowerType} = 'CHAPTER' AND ${table.borrowerUserId} IS NULL AND ${table.chapterId} IS NOT NULL)`
    )
  ]
);
var reservationLines = sqliteTable(
  "reservation_lines",
  {
    id: text("id").primaryKey(),
    reservationId: text("reservation_id").notNull().references(() => reservations.id, { onDelete: "cascade" }),
    equipmentItemId: text("equipment_item_id").notNull().references(() => equipmentItems.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull()
  },
  (table) => [
    uniqueIndex("reservation_line_equipment").on(table.reservationId, table.equipmentItemId),
    index("reservation_lines_equipment").on(table.equipmentItemId),
    check("reservation_line_quantity", sql`${table.quantity} > 0`)
  ]
);
var reservationAssets = sqliteTable(
  "reservation_assets",
  {
    id: text("id").primaryKey(),
    reservationId: text("reservation_id").notNull().references(() => reservations.id, { onDelete: "restrict" }),
    reservationLineId: text("reservation_line_id").notNull().references(() => reservationLines.id, { onDelete: "restrict" }),
    assetId: text("asset_id").notNull().references(() => assets.id, { onDelete: "restrict" }),
    state: text("state", { enum: ["RESERVED", "BORROWED", "RETURNED", "RELEASED"] }).notNull().default("RESERVED"),
    actualPickupAt: integer("actual_pickup_at"),
    checkedOutByUserId: text("checked_out_by_user_id").references(() => authUsers.id, {
      onDelete: "set null"
    }),
    actualReturnAt: integer("actual_return_at"),
    checkedInByUserId: text("checked_in_by_user_id").references(() => authUsers.id, {
      onDelete: "set null"
    }),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull()
  },
  (table) => [
    uniqueIndex("reservation_asset_once").on(table.reservationId, table.assetId),
    uniqueIndex("reservation_assets_one_borrowed").on(table.assetId).where(sql`${table.state} = 'BORROWED'`),
    index("reservation_assets_asset").on(table.assetId),
    index("reservation_assets_reservation").on(table.reservationId),
    index("reservation_assets_line").on(table.reservationLineId)
  ]
);
var notifications = sqliteTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => authUsers.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    message: text("message").notNull(),
    reservationId: text("reservation_id").references(() => reservations.id, {
      onDelete: "set null"
    }),
    readAt: integer("read_at"),
    createdAt: integer("created_at").notNull()
  },
  (table) => [index("notifications_user_created").on(table.userId, table.createdAt)]
);
var auditEvents = sqliteTable(
  "audit_events",
  {
    id: text("id").primaryKey(),
    actorUserId: text("actor_user_id").references(() => authUsers.id, { onDelete: "restrict" }),
    actorType: text("actor_type", { enum: ["USER", "SYSTEM"] }).notNull().default("USER"),
    actorId: text("actor_id"),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action").notNull(),
    createdAt: integer("created_at").notNull(),
    data: text("data", { mode: "json" }).notNull().default("{}")
  },
  (table) => [
    index("audit_entity_time").on(table.entityType, table.entityId, table.createdAt),
    index("audit_actor_time").on(table.actorUserId, table.createdAt)
  ]
);
var idempotencyKeys = sqliteTable(
  "idempotency_keys",
  {
    actorId: text("actor_id").notNull().references(() => authUsers.id, { onDelete: "cascade" }),
    operation: text("operation").notNull(),
    key: text("key").notNull(),
    response: text("response", { mode: "json" }).notNull(),
    createdAt: integer("created_at").notNull()
  },
  (table) => [
    primaryKey({ columns: [table.actorId, table.operation, table.key] }),
    index("idempotency_created").on(table.createdAt)
  ]
);
var rateLimitBuckets = sqliteTable("rate_limit_buckets", {
  keyHash: text("key_hash").primaryKey(),
  windowStart: integer("window_start").notNull(),
  count: integer("count").notNull()
});
var notificationEmails = sqliteTable(
  "notification_emails",
  {
    notificationId: text("notification_id").primaryKey().references(() => notifications.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["PENDING", "SENDING", "SENT", "SKIPPED"] }).notNull().default("PENDING"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: integer("next_attempt_at").notNull().default(0),
    sentAt: integer("sent_at")
  },
  (table) => [
    index("notification_emails_pending").on(table.status, table.nextAttemptAt),
    check(
      "notification_email_status",
      sql`${table.status} IN ('PENDING','SENDING','SENT','SKIPPED')`
    )
  ]
);
var extensionRequests = sqliteTable(
  "extension_requests",
  {
    id: text("id").primaryKey(),
    reservationId: text("reservation_id").notNull().references(() => reservations.id, { onDelete: "cascade" }),
    previousReturnAt: integer("previous_return_at").notNull(),
    requestedReturnAt: integer("requested_return_at").notNull(),
    status: text("status", { enum: ["PENDING", "APPROVED", "DECLINED", "CLOSED"] }).notNull().default("PENDING"),
    reason: text("reason"),
    answeredByUserId: text("answered_by_user_id").references(() => authUsers.id, {
      onDelete: "set null"
    }),
    answeredAt: integer("answered_at"),
    createdAt: integer("created_at").notNull()
  },
  (table) => [
    index("extension_requests_reservation").on(table.reservationId, table.createdAt),
    uniqueIndex("extension_requests_one_pending").on(table.reservationId).where(sql`${table.status} = 'PENDING'`)
  ]
);
var damagePhotos = sqliteTable("damage_photos", {
  id: text("id").primaryKey(),
  data: blob("data", { mode: "buffer" }).notNull(),
  createdAt: integer("created_at").notNull()
});
var damageReports = sqliteTable(
  "damage_reports",
  {
    id: text("id").primaryKey(),
    assetId: text("asset_id").notNull().references(() => assets.id, { onDelete: "cascade" }),
    reservationId: text("reservation_id").notNull().references(() => reservations.id, { onDelete: "restrict" }),
    reportedByUserId: text("reported_by_user_id").references(() => authUsers.id, {
      onDelete: "set null"
    }),
    note: text("note").notNull(),
    photoId: text("photo_id").references(() => damagePhotos.id, { onDelete: "set null" }),
    createdAt: integer("created_at").notNull(),
    resolvedAt: integer("resolved_at"),
    resolvedByUserId: text("resolved_by_user_id").references(() => authUsers.id, {
      onDelete: "set null"
    })
  },
  (table) => [
    uniqueIndex("damage_report_once").on(table.reservationId, table.assetId),
    index("damage_reports_asset").on(table.assetId, table.resolvedAt)
  ]
);
var kits = sqliteTable("kits", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});
var kitItems = sqliteTable(
  "kit_items",
  {
    kitId: text("kit_id").notNull().references(() => kits.id, { onDelete: "cascade" }),
    equipmentItemId: text("equipment_item_id").notNull().references(() => equipmentItems.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull()
  },
  (table) => [
    primaryKey({ columns: [table.kitId, table.equipmentItemId] }),
    index("kit_items_equipment").on(table.equipmentItemId)
  ]
);
var pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => authUsers.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: integer("created_at").notNull()
  },
  (table) => [index("push_subscriptions_user").on(table.userId)]
);
var notificationPushes = sqliteTable(
  "notification_pushes",
  {
    notificationId: text("notification_id").notNull().references(() => notifications.id, { onDelete: "cascade" }),
    subscriptionId: text("subscription_id").notNull().references(() => pushSubscriptions.id, { onDelete: "cascade" }),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: integer("next_attempt_at").notNull().default(0)
  },
  (table) => [
    primaryKey({ columns: [table.notificationId, table.subscriptionId] }),
    index("notification_pushes_due").on(table.nextAttemptAt)
  ]
);
var authSchema = {
  user: authUsers,
  session: authSessions,
  account: authAccounts,
  verification: authVerifications,
  rateLimit: authRateLimits
};
var schema = {
  ...authSchema,
  chapters,
  equipmentItems,
  assets,
  reservations,
  reservationLines,
  reservationAssets,
  notifications,
  notificationEmails,
  auditEvents,
  idempotencyKeys,
  rateLimitBuckets,
  extensionRequests,
  damagePhotos,
  damageReports,
  kits,
  kitItems,
  pushSubscriptions,
  notificationPushes
};

// src/worker/database.ts
function createDatabase(client) {
  return drizzle({ client, schema });
}
function queueWrites(client) {
  let last = Promise.resolve();
  const turn = async () => {
    let release = () => {
    };
    const previous = last;
    last = new Promise((resolve) => release = resolve);
    await previous;
    return release;
  };
  const execute = client.execute.bind(client);
  const transaction = client.transaction.bind(client);
  client.execute = (async (statement, args) => {
    const sql2 = typeof statement === "string" ? statement : statement.sql;
    if (/^\s*(select|pragma)\b/i.test(sql2)) return execute(statement, args);
    const release = await turn();
    try {
      return await execute(statement, args);
    } finally {
      release();
    }
  });
  client.transaction = (async (mode = "write") => {
    if (mode === "read") return transaction(mode);
    const release = await turn();
    try {
      const opened = await transaction(mode);
      const close = opened.close.bind(opened);
      const commit = opened.commit.bind(opened);
      const rollback = opened.rollback.bind(opened);
      opened.close = () => {
        close();
        release();
      };
      opened.commit = async () => {
        await commit();
        release();
      };
      opened.rollback = async () => {
        await rollback();
        release();
      };
      return opened;
    } catch (error) {
      release();
      throw error;
    }
  });
  return client;
}
function createLibSqlClient(url, authToken) {
  const client = createClient({ url, authToken, timeout: 5e3 });
  return url.startsWith("file:") ? queueWrites(client) : client;
}

// src/worker/routes/board-reservations.ts
var boardReservationRoutes = new Hono2();
boardReservationRoutes.get("/api/v1/board/pending-count", async (c) => {
  const row = await one(
    c.env.CLIENT,
    "SELECT (SELECT COUNT(*) FROM reservations WHERE status='PENDING')+(SELECT COUNT(*) FROM extension_requests WHERE status='PENDING') AS count"
  );
  return c.json({ pending: Number(row?.count ?? 0) });
});
boardReservationRoutes.get(
  "/api/v1/board/dashboard",
  async (c) => c.json(await boardDashboard(c.env))
);
boardReservationRoutes.get("/api/v1/board/reservations", async (c) => {
  const startStr = c.req.query("start");
  const endStr = c.req.query("end");
  let start;
  let end;
  if (startStr !== void 0 || endStr !== void 0) {
    if (!startStr || !endStr || !Number.isFinite(Date.parse(startStr)) || !Number.isFinite(Date.parse(endStr))) {
      return jsonError(c, 400, "VALIDATION", "Valid start and end dates are required.");
    }
    start = Date.parse(startStr);
    end = Date.parse(endStr);
    if (start >= end) {
      return jsonError(c, 400, "VALIDATION", "Start date must be before end date.");
    }
  }
  const { offset, limit: limit2 } = pagination(
    Number(c.req.query("offset") ?? 0),
    Number(c.req.query("limit") ?? 100)
  );
  const state = c.req.query("state");
  if (state !== void 0 && state !== "open" && state !== "past")
    return jsonError(c, 400, "VALIDATION", "The state must be open or past.");
  return c.json(await listBoardReservations(c.env, { offset, limit: limit2, start, end, state }));
});
boardReservationRoutes.get("/api/v1/board/reservations/:id/borrower", async (c) => {
  const reservation = await getReservation(c.env, c.req.param("id"));
  if (!reservation) return jsonError(c, 404, "NOT_FOUND", "Reservation not found.");
  const userId = reservation.borrower.type === "PERSON" ? reservation.borrower.id : reservation.requestedBy.id;
  const [person] = await c.env.DB.select({
    name: schema_exports.authUsers.name,
    email: schema_exports.authUsers.email,
    phone: schema_exports.authUsers.phone
  }).from(schema_exports.authUsers).where(eq(schema_exports.authUsers.id, userId)).limit(1);
  if (!person) return jsonError(c, 404, "NOT_FOUND", "Borrower not found.");
  const count = await c.env.CLIENT.execute({
    sql: "SELECT COUNT(DISTINCT r.id) AS count FROM reservations r WHERE " + (reservation.borrower.type === "PERSON" ? "r.borrower_type='PERSON' AND r.borrower_user_id=?" : "r.borrower_type='CHAPTER' AND r.chapter_id=?") + " AND EXISTS (SELECT 1 FROM reservation_assets ra WHERE ra.reservation_id=r.id AND ra.actual_pickup_at IS NOT NULL)",
    args: [reservation.borrower.id]
  });
  const materials = await c.env.CLIENT.execute({
    sql: "SELECT COUNT(CASE WHEN ra.actual_pickup_at IS NOT NULL THEN 1 END) AS collected_count, COUNT(CASE WHEN ra.state='BORROWED' THEN 1 END) AS borrowed_count FROM reservations r INNER JOIN reservation_assets ra ON ra.reservation_id=r.id WHERE " + (reservation.borrower.type === "PERSON" ? "r.borrower_type='PERSON' AND r.borrower_user_id=?" : "r.borrower_type='CHAPTER' AND r.chapter_id=?"),
    args: [reservation.borrower.id]
  });
  const collectedTotal = Number(materials.rows[0]?.collected_count ?? 0);
  const borrowedNow = Number(materials.rows[0]?.borrowed_count ?? 0);
  return c.json({
    ...person,
    borrowingCount: Number(count.rows[0]?.count ?? 0),
    chapterName: reservation.borrower.type === "CHAPTER" ? reservation.borrower.name : null,
    totalCollected: collectedTotal,
    stillBorrowed: borrowedNow
  });
});
boardReservationRoutes.get("/api/v1/board/reservations/:id", async (c) => {
  const reservation = await getReservation(c.env, c.req.param("id"), true);
  if (!reservation) return jsonError(c, 404, "NOT_FOUND", "Reservation not found.");
  const candidates = await Promise.all(
    reservation.items.map(async (item) => ({
      lineId: item.lineId,
      assets: reservation.status === "APPROVED" ? (await findAvailableAssets(
        c.env.CLIENT,
        item.equipmentItemId,
        Date.parse(reservation.pickupAt),
        Date.parse(reservation.returnAt)
      )).filter(
        (asset) => !item.assignedAssets?.some((collected) => collected.id === asset.id)
      ).map((asset) => ({
        id: asset.id,
        assetCode: asset.asset_code,
        serialNumber: asset.serial_number,
        state: asset.state
      })) : []
    }))
  );
  return c.json({ ...reservation, allocationCandidates: candidates });
});
var assignmentsSchema = z3.record(z3.string(), z3.array(z3.string()));
boardReservationRoutes.post("/api/v1/board/reservations/:id/handover", async (c) => {
  const parsed = z3.object({ assetIds: z3.array(z3.string().min(1)).min(1).max(500) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(c, 400, "VALIDATION", "Select the material labels actually handed over.");
  return c.json(
    await handoverReservation(c.env, c.get("actor"), c.req.param("id"), parsed.data.assetIds)
  );
});
boardReservationRoutes.post("/api/v1/board/reservations/:id/record", async (c) => {
  const parsed = z3.object({
    operation: z3.enum(["GIVE", "RETURN"]),
    quantities: z3.record(z3.string(), z3.number().int().min(0).max(100)).optional(),
    damage: z3.object({
      assetIds: z3.array(z3.string().min(1)).min(1).max(100),
      note: z3.string().trim().min(1).max(500),
      photo: z3.string().max(MAX_PHOTO_TEXT).optional()
    }).strict().optional()
  }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(c, 400, "VALIDATION", "Check the quantities and the damage description.");
  return c.json(
    await recordHandover(
      c.env,
      c.get("actor"),
      c.req.param("id"),
      parsed.data.operation,
      parsed.data.quantities,
      parsed.data.damage
    )
  );
});
boardReservationRoutes.post("/api/v1/board/reservations/:id/approve", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = z3.object({ assignments: assignmentsSchema.optional() }).safeParse(body);
  if (!parsed.success) return jsonError(c, 400, "VALIDATION", "Asset assignments are invalid.");
  return c.json(
    await approveReservation(c.env, c.get("actor"), c.req.param("id"), parsed.data.assignments)
  );
});
boardReservationRoutes.post("/api/v1/board/reservations/:id/decline", async (c) => {
  const parsed = z3.object({ reason: z3.string().max(300).optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success)
    return jsonError(c, 400, "VALIDATION", "Keep the reason under 300 characters.");
  return c.json(
    await declineReservation(c.env, c.get("actor"), c.req.param("id"), parsed.data.reason)
  );
});
boardReservationRoutes.delete("/api/v1/board/reservations/:id", async (c) => {
  const force = c.req.query("force") === "true";
  if (force) {
    return c.json(await forceDeleteReservation(c.env, c.get("actor"), c.req.param("id")));
  }
  return c.json(await cancelReservation(c.env, c.get("actor"), c.req.param("id"), true));
});
boardReservationRoutes.delete("/api/v1/board/reservations/:id/force", async (c) => {
  return c.json(await forceDeleteReservation(c.env, c.get("actor"), c.req.param("id")));
});
boardReservationRoutes.patch("/api/v1/board/reservations/:id/window", async (c) => {
  const parsed = z3.object({ pickupAt: isoTime, returnAt: isoTime, assignments: assignmentsSchema.optional() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(
      c,
      400,
      "VALIDATION",
      parsed.error.issues[0]?.message ?? "Choose a valid reservation window."
    );
  return c.json(
    await rescheduleReservation(
      c.env,
      c.get("actor"),
      c.req.param("id"),
      Date.parse(parsed.data.pickupAt),
      Date.parse(parsed.data.returnAt),
      parsed.data.assignments
    )
  );
});
boardReservationRoutes.get("/api/v1/board/calendar", async (c) => {
  const start = c.req.query("start");
  const end = c.req.query("end");
  if (!start || !end)
    return jsonError(c, 400, "INVALID_TIME_RANGE", "Choose a calendar date range.");
  return c.json(
    await calendarEvents(c.env, Date.parse(start), Date.parse(end), {
      equipmentItemId: c.req.query("equipmentItemId"),
      borrower: c.req.query("borrower"),
      status: c.req.query("status")
    })
  );
});
boardReservationRoutes.post("/api/v1/board/scan", async (c) => {
  const actor = c.get("actor");
  if (await isRateLimited(c.env, `scan:${actor.id}`, 180))
    return jsonError(c, 429, "RATE_LIMITED", "Scanner is busy. Wait a moment and try again.");
  const parsed = z3.object({
    qrToken: z3.string().min(1).max(256),
    reservationId: z3.string().min(1).optional(),
    operation: z3.enum(["CHECKED_OUT", "RETURNED"]).optional()
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return jsonError(c, 400, "INVALID_ASSET", "This QR code is not valid.");
  const idempotencyKey = c.req.header("Idempotency-Key") || crypto.randomUUID();
  return c.json(
    await scanAsset(
      c.env,
      actor,
      parsed.data.qrToken,
      idempotencyKey,
      parsed.data.reservationId,
      parsed.data.operation
    )
  );
});
boardReservationRoutes.patch("/api/v1/board/reservations/:id/chapter", async (c) => {
  const parsed = z3.object({ chapterId: z3.string().min(1).nullable() }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return jsonError(c, 400, "VALIDATION", "Choose a valid project or team.");
  const reservationId = c.req.param("id");
  const reservation = await getReservation(c.env, reservationId);
  if (!reservation) return jsonError(c, 404, "NOT_FOUND", "Reservation not found.");
  const chapterId = parsed.data.chapterId;
  if (chapterId) {
    const chapter = await c.env.DB.select({ id: schema_exports.chapters.id }).from(schema_exports.chapters).where(and(eq(schema_exports.chapters.id, chapterId), eq(schema_exports.chapters.active, true))).limit(1);
    if (!chapter.length)
      return jsonError(c, 400, "VALIDATION", "That project or team is unavailable.");
  }
  const actor = c.get("actor");
  const now = Date.now();
  await write(c.env, async (tx) => {
    await tx.execute({
      sql: "UPDATE reservations SET borrower_type=?,borrower_user_id=?,chapter_id=?,updated_at=? WHERE id=?",
      args: [
        chapterId ? "CHAPTER" : "PERSON",
        chapterId ? null : reservation.requestedBy.id,
        chapterId,
        now,
        reservationId
      ]
    });
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
      args: [
        randomId("audit"),
        actor.id,
        "RESERVATION",
        reservationId,
        "RESERVATION_PROJECT_ASSIGNED",
        now,
        JSON.stringify({ chapterId })
      ]
    });
  });
  return c.json(await getReservation(c.env, reservationId));
});
boardReservationRoutes.get(
  "/api/v1/board/audit",
  async (c) => c.json(await listBoardAudit(c.env, pagination(Number(c.req.query("offset") ?? 0))))
);

// src/worker/routes/catalogue.ts
import { Hono as Hono3 } from "hono";
import { z as z4 } from "zod";
var catalogueRoutes = new Hono3();
catalogueRoutes.get("/api/v1/catalogue", async (c) => {
  const { pickupAt, returnAt } = intervalFromQuery(new URL(c.req.url).searchParams);
  return c.json(await listCatalogue(c.env, pickupAt, returnAt));
});
catalogueRoutes.get("/api/v1/equipment/:id/availability", async (c) => {
  const { pickupAt, returnAt } = intervalFromQuery(new URL(c.req.url).searchParams);
  const stock = await currentStock(c.env);
  const id2 = c.req.param("id");
  if (!stock.has(id2)) return jsonError(c, 404, "NOT_FOUND", "Equipment not found.");
  return c.json({ available: freeUnits(stock, id2, pickupAt, returnAt) > 0 });
});
catalogueRoutes.post("/api/v1/availability", async (c) => {
  const parsed = z4.object({ pickupAt: isoTime, returnAt: isoTime, items: selectionItems }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return jsonError(c, 400, "VALIDATION", "Check the selected quantities.");
  const pickupAt = Date.parse(parsed.data.pickupAt);
  const returnAt = Date.parse(parsed.data.returnAt);
  if (pickupAt >= returnAt)
    return jsonError(c, 400, "INVALID_TIME_RANGE", "Choose a pickup time before the return time.");
  return c.json(await checkSelection(c.env, pickupAt, returnAt, parsed.data.items));
});

// src/worker/routes/chapters.ts
import { Hono as Hono4 } from "hono";
import { z as z5 } from "zod";
import { asc } from "drizzle-orm";
var chapterRoutes = new Hono4();
chapterRoutes.get("/api/v1/board/chapters", async (c) => {
  const chapters2 = await c.env.DB.select().from(schema_exports.chapters).orderBy(asc(schema_exports.chapters.name));
  return c.json(chapters2);
});
chapterRoutes.post("/api/v1/board/chapters", async (c) => {
  const parsed = z5.object({
    name: z5.string().trim().min(1).max(120),
    shortCode: z5.string().trim().min(2).max(24).regex(/^[A-Za-z0-9-]+$/)
  }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(c, 400, "VALIDATION", "Enter a chapter name and short code.");
  const timestamp = Date.now();
  const chapterId = randomId("chapter");
  await write(c.env, async (tx) => {
    await tx.execute({
      sql: "INSERT INTO chapters(id,name,short_code,active,created_at,updated_at) VALUES(?,?,?,1,?,?)",
      args: [
        chapterId,
        parsed.data.name,
        parsed.data.shortCode.toUpperCase(),
        timestamp,
        timestamp
      ]
    });
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,'CHAPTER',?,'CHAPTER_CREATED',?,'{}')",
      args: [randomId("audit"), c.get("actor").id, chapterId, timestamp]
    });
  });
  return c.json(
    { id: chapterId, ...parsed.data, shortCode: parsed.data.shortCode.toUpperCase(), active: true },
    201
  );
});
chapterRoutes.patch("/api/v1/board/chapters/:id", async (c) => {
  const parsed = z5.object({ active: z5.boolean() }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(c, 400, "VALIDATION", "Choose whether this chapter is active.");
  await write(c.env, async (tx) => {
    const result = await tx.execute({
      sql: "UPDATE chapters SET active=?,updated_at=? WHERE id=?",
      args: [parsed.data.active ? 1 : 0, Date.now(), c.req.param("id")]
    });
    if (!result.rowsAffected) throw new DomainError(404, "NOT_FOUND", "Chapter not found.");
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,'CHAPTER',?,'CHAPTER_UPDATED',?,?)",
      args: [
        randomId("audit"),
        c.get("actor").id,
        c.req.param("id"),
        Date.now(),
        JSON.stringify(parsed.data)
      ]
    });
  });
  return c.json({ ok: true });
});
chapterRoutes.delete("/api/v1/board/chapters/:id", async (c) => {
  const id2 = c.req.param("id");
  await write(c.env, async (tx) => {
    const reservations2 = await tx.execute({
      sql: "SELECT id FROM reservations WHERE chapter_id=? LIMIT 1",
      args: [id2]
    });
    if (reservations2.rows.length)
      throw new DomainError(
        409,
        "RESERVATION_CONFLICT",
        "Cannot delete a chapter that has reservations. Deactivate it instead."
      );
    const result = await tx.execute({ sql: "DELETE FROM chapters WHERE id=?", args: [id2] });
    if (!result.rowsAffected) throw new DomainError(404, "NOT_FOUND", "Chapter not found.");
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,'CHAPTER',?,'CHAPTER_DELETED',?,'{}')",
      args: [randomId("audit"), c.get("actor").id, id2, Date.now()]
    });
  });
  return c.json({ ok: true });
});

// src/worker/routes/extensions.ts
import { Hono as Hono5 } from "hono";
import { z as z6 } from "zod";
var extensionRoutes = new Hono5().post("/api/v1/reservations/:id/extension", async (c) => {
  const { returnAt } = await readBody(
    c.req,
    z6.object({ returnAt: isoTime }).strict(),
    "Choose a new return time."
  );
  return c.json(
    await requestExtension(c.env, c.get("actor"), c.req.param("id"), Date.parse(returnAt))
  );
}).post("/api/v1/board/reservations/:id/extension", async (c) => {
  const { approve, reason } = await readBody(
    c.req,
    z6.object({ approve: z6.boolean(), reason: z6.string().max(300).optional() }).strict(),
    "Approve or decline, with a reason under 300 characters."
  );
  return c.json(await answerExtension(c.env, c.get("actor"), c.req.param("id"), approve, reason));
});

// src/worker/routes/insights.ts
import { Hono as Hono6 } from "hono";
var insightRoutes = new Hono6().get("/api/v1/board/statistics", async (c) => {
  const days = Number(c.req.query("days") ?? 90);
  if (![30, 90, 365].includes(days))
    throw new DomainError(400, "VALIDATION", "Choose 30, 90 or 365 days.");
  return c.json(await statistics(c.env, days));
}).get(
  "/api/v1/board/damage/:id/photo",
  async (c) => c.body(await damagePhoto(c.env, c.req.param("id")), 200, { "Content-Type": "image/jpeg" })
);

// src/worker/routes/inventory.ts
import { Hono as Hono7 } from "hono";
import { z as z7 } from "zod";
import { asc as asc2, eq as eq2 } from "drizzle-orm";
var inventoryRoutes = new Hono7();
inventoryRoutes.get("/api/v1/board/inventory", async (c) => {
  const origin = siteOrigin(c.env, c.req.url);
  const equipment = await c.env.DB.select({
    id: schema_exports.equipmentItems.id,
    name: schema_exports.equipmentItems.name,
    description: schema_exports.equipmentItems.description,
    category: schema_exports.equipmentItems.category,
    imageUrl: schema_exports.equipmentItems.imageUrl,
    active: schema_exports.equipmentItems.active
  }).from(schema_exports.equipmentItems).orderBy(asc2(schema_exports.equipmentItems.category), asc2(schema_exports.equipmentItems.name));
  const assets2 = await c.env.CLIENT.execute({
    sql: `SELECT a.id,a.equipment_item_id AS equipmentItemId,a.asset_code AS assetCode,a.qr_token AS qrToken,
                 a.serial_number AS serialNumber,a.state,a.active,a.last_scan_at AS lastScanAt,e.name AS equipmentName
            FROM assets a INNER JOIN equipment_items e ON e.id=a.equipment_item_id ORDER BY e.name,a.asset_code`
  });
  const grouped = new Map(
    equipment.map((item) => [item.id, { ...item, assets: [] }])
  );
  const assignments = await c.env.CLIENT.execute(`SELECT ra.asset_id,r.pickup_at AS pickupAt,r.return_at AS returnAt,
    CASE WHEN r.borrower_type='PERSON' THEN u.name ELSE ch.name END AS borrowerName
    FROM reservation_assets ra JOIN reservations r ON r.id=ra.reservation_id
    LEFT JOIN user u ON u.id=r.borrower_user_id LEFT JOIN chapters ch ON ch.id=r.chapter_id
    WHERE ra.state IN ('RESERVED','BORROWED') AND r.status IN ('APPROVED','CANCELLED') ORDER BY r.pickup_at`);
  const damage = await openDamage(c.env);
  const nextByAsset = /* @__PURE__ */ new Map();
  for (const assignment of assignments.rows)
    if (!nextByAsset.has(String(assignment.asset_id)))
      nextByAsset.set(String(assignment.asset_id), assignment);
  for (const raw of assets2.rows) {
    const item = grouped.get(String(raw.equipmentItemId));
    if (!item) continue;
    const nextReservation = nextByAsset.get(String(raw.id));
    item.assets.push({
      id: raw.id,
      assetCode: raw.assetCode,
      qrUrl: new URL(`/scan/${String(raw.qrToken)}`, origin).toString(),
      serialNumber: raw.serialNumber,
      state: raw.state,
      active: Boolean(raw.active),
      damage: damage.get(String(raw.id)) ?? null,
      nextReservation: nextReservation ? {
        pickupAt: new Date(Number(nextReservation.pickupAt)).toISOString(),
        returnAt: new Date(Number(nextReservation.returnAt)).toISOString(),
        borrowerName: nextReservation.borrowerName
      } : null
    });
  }
  return c.json([...grouped.values()]);
});
var equipmentSchema = z7.object({
  name: z7.string().trim().min(1).max(160),
  description: z7.string().max(1e3).default(""),
  category: z7.string().trim().min(1).max(80),
  imageUrl: z7.url({ protocol: /^https$/ }).max(1e3).nullable().optional()
}).strict();
inventoryRoutes.post("/api/v1/board/equipment", async (c) => {
  const parsed = equipmentSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(
      c,
      400,
      "VALIDATION",
      parsed.error.issues[0]?.message ?? "Equipment details are invalid."
    );
  const timestamp = Date.now();
  const itemId = randomId("equipment");
  await write(c.env, async (tx) => {
    await tx.execute({
      sql: "INSERT INTO equipment_items(id,name,description,category,image_url,active,created_at,updated_at) VALUES(?,?,?,?,?,1,?,?)",
      args: [
        itemId,
        parsed.data.name,
        parsed.data.description,
        parsed.data.category,
        parsed.data.imageUrl ?? null,
        timestamp,
        timestamp
      ]
    });
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
      args: [
        randomId("audit"),
        c.get("actor").id,
        "EQUIPMENT",
        itemId,
        "EQUIPMENT_CREATED",
        timestamp,
        "{}"
      ]
    });
  });
  return c.json({ id: itemId, ...parsed.data, active: true, assets: [] }, 201);
});
inventoryRoutes.patch("/api/v1/board/equipment/:id", async (c) => {
  const parsed = z7.object({ active: z7.boolean() }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(c, 400, "VALIDATION", "Choose whether this equipment is active.");
  const id2 = c.req.param("id");
  return c.json(
    await write(c.env, async (tx) => {
      const equipment = await one(
        tx,
        "SELECT id, active FROM equipment_items WHERE id=?",
        [id2]
      );
      if (!equipment) throw new DomainError(404, "NOT_FOUND", "Equipment not found.");
      if (!parsed.data.active && equipment.active) {
        const capacityRow = await one(
          tx,
          "SELECT COUNT(*) AS count FROM assets WHERE equipment_item_id=? AND active=1 AND state NOT IN ('OUT_OF_SERVICE','RETIRED')",
          [id2]
        );
        const usableCount = Number(capacityRow?.count ?? 0);
        await assertCanReduceCapacity(tx, id2, usableCount, "deactivate this equipment");
      }
      const timestamp = Date.now();
      await tx.execute({
        sql: "UPDATE equipment_items SET active=?, updated_at=? WHERE id=?",
        args: [parsed.data.active ? 1 : 0, timestamp, id2]
      });
      await tx.execute({
        sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
        args: [
          randomId("audit"),
          c.get("actor").id,
          "EQUIPMENT",
          id2,
          parsed.data.active ? "EQUIPMENT_ACTIVATED" : "EQUIPMENT_DISABLED",
          timestamp,
          JSON.stringify({ active: parsed.data.active })
        ]
      });
      return { ok: true };
    })
  );
});
inventoryRoutes.delete("/api/v1/board/equipment/:id", async (c) => {
  const id2 = c.req.param("id");
  return c.json(
    await write(c.env, async (tx) => {
      const equipment = await one(tx, "SELECT id FROM equipment_items WHERE id=?", [
        id2
      ]);
      if (!equipment) throw new DomainError(404, "NOT_FOUND", "Equipment not found.");
      const borrowed = await one(
        tx,
        "SELECT COUNT(*) AS count FROM assets WHERE equipment_item_id=? AND state='BORROWED'",
        [id2]
      );
      if (Number(borrowed?.count ?? 0) > 0) {
        throw new DomainError(
          409,
          "RESERVATION_CONFLICT",
          "Cannot delete equipment while some of its assets are currently borrowed."
        );
      }
      const capacityRow = await one(
        tx,
        "SELECT COUNT(*) AS count FROM assets WHERE equipment_item_id=? AND active=1 AND state NOT IN ('OUT_OF_SERVICE','RETIRED')",
        [id2]
      );
      const usableCount = Number(capacityRow?.count ?? 0);
      await assertCanReduceCapacity(tx, id2, usableCount, "delete this equipment");
      const lines = await one(
        tx,
        "SELECT COUNT(*) AS count FROM reservation_lines WHERE equipment_item_id=?",
        [id2]
      );
      if (Number(lines?.count ?? 0) > 0) {
        throw new DomainError(
          409,
          "RESERVATION_CONFLICT",
          "Cannot delete equipment associated with existing reservations."
        );
      }
      await tx.execute({ sql: "DELETE FROM assets WHERE equipment_item_id=?", args: [id2] });
      await tx.execute({ sql: "DELETE FROM equipment_items WHERE id=?", args: [id2] });
      await tx.execute({
        sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
        args: [
          randomId("audit"),
          c.get("actor").id,
          "EQUIPMENT",
          id2,
          "EQUIPMENT_DELETED",
          Date.now(),
          "{}"
        ]
      });
      return { ok: true };
    })
  );
});
inventoryRoutes.post("/api/v1/board/equipment/:id/assets", async (c) => {
  const parsed = z7.object({
    assetCode: z7.string().trim().min(1).max(80),
    serialNumber: z7.string().trim().max(120).nullable().optional()
  }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return jsonError(c, 400, "VALIDATION", "Enter a valid asset code.");
  const equipment = await c.env.DB.select({
    id: schema_exports.equipmentItems.id,
    active: schema_exports.equipmentItems.active,
    name: schema_exports.equipmentItems.name
  }).from(schema_exports.equipmentItems).where(eq2(schema_exports.equipmentItems.id, c.req.param("id"))).limit(1);
  if (!equipment[0] || !equipment[0].active)
    return jsonError(c, 404, "NOT_FOUND", "Active equipment was not found.");
  const origin = siteOrigin(c.env, c.req.url);
  const assetId = randomId("asset");
  const qrToken = createQrToken();
  const timestamp = Date.now();
  await write(c.env, async (tx) => {
    await tx.execute({
      sql: "INSERT INTO assets(id,equipment_item_id,asset_code,qr_token,serial_number,state,active,created_at,updated_at) VALUES(?,?,?,?,?,'AVAILABLE',1,?,?)",
      args: [
        assetId,
        c.req.param("id"),
        parsed.data.assetCode,
        qrToken,
        parsed.data.serialNumber ?? null,
        timestamp,
        timestamp
      ]
    });
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
      args: [
        randomId("audit"),
        c.get("actor").id,
        "ASSET",
        assetId,
        "ASSET_CREATED",
        timestamp,
        JSON.stringify({ assetCode: parsed.data.assetCode })
      ]
    });
  });
  return c.json(
    {
      id: assetId,
      assetCode: parsed.data.assetCode,
      qrUrl: new URL(`/scan/${qrToken}`, origin).toString(),
      state: "AVAILABLE",
      active: true
    },
    201
  );
});
inventoryRoutes.patch("/api/v1/board/assets/:id", async (c) => {
  const parsed = z7.object({ state: z7.enum(["AVAILABLE", "OUT_OF_SERVICE", "RETIRED"]) }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return jsonError(c, 400, "VALIDATION", "Choose a valid asset state.");
  const assetId = c.req.param("id");
  return c.json(
    await write(c.env, async (tx) => {
      const asset = await one(tx, "SELECT id, equipment_item_id, state, active FROM assets WHERE id=?", [assetId]);
      if (!asset) throw new DomainError(404, "NOT_FOUND", "Asset not found.");
      if (asset.state === "BORROWED") {
        throw new DomainError(
          409,
          "RESERVATION_CONFLICT",
          "Return the asset before changing its state."
        );
      }
      if (asset.state === "RETIRED" && parsed.data.state !== "RETIRED") {
        throw new DomainError(409, "INVALID_ASSET", "Retired assets cannot be restored.");
      }
      if (asset.active && asset.state === "AVAILABLE" && ["OUT_OF_SERVICE", "RETIRED"].includes(parsed.data.state)) {
        await assertCanReduceCapacity(
          tx,
          asset.equipment_item_id,
          1,
          parsed.data.state === "RETIRED" ? "retire this asset" : "mark this asset out of service"
        );
      }
      const timestamp = Date.now();
      await tx.execute({
        sql: "UPDATE assets SET state=?, active=?, updated_at=? WHERE id=?",
        args: [parsed.data.state, parsed.data.state !== "RETIRED" ? 1 : 0, timestamp, assetId]
      });
      if (parsed.data.state !== "OUT_OF_SERVICE")
        await resolveDamage(tx, assetId, c.get("actor").id);
      await tx.execute({
        sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
        args: [
          randomId("audit"),
          c.get("actor").id,
          "ASSET",
          assetId,
          parsed.data.state === "RETIRED" ? "ASSET_DISABLED" : "ASSET_STATE_CHANGED",
          timestamp,
          JSON.stringify({ state: parsed.data.state })
        ]
      });
      return { ok: true };
    })
  );
});
inventoryRoutes.delete("/api/v1/board/assets/:id", async (c) => {
  const assetId = c.req.param("id");
  return c.json(
    await write(c.env, async (tx) => {
      const asset = await one(tx, "SELECT id, equipment_item_id, state, active FROM assets WHERE id=?", [assetId]);
      if (!asset) throw new DomainError(404, "NOT_FOUND", "Asset not found.");
      if (asset.state === "BORROWED") {
        throw new DomainError(
          409,
          "RESERVATION_CONFLICT",
          "Cannot delete an asset that is currently borrowed."
        );
      }
      if (asset.active && asset.state === "AVAILABLE") {
        await assertCanReduceCapacity(tx, asset.equipment_item_id, 1, "delete this asset");
      }
      await tx.execute({ sql: "DELETE FROM assets WHERE id=?", args: [assetId] });
      await tx.execute({
        sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
        args: [
          randomId("audit"),
          c.get("actor").id,
          "ASSET",
          assetId,
          "ASSET_DELETED",
          Date.now(),
          "{}"
        ]
      });
      return { ok: true };
    })
  );
});

// src/worker/routes/kits.ts
import { Hono as Hono8 } from "hono";
import { z as z8 } from "zod";

// src/worker/kits.ts
async function readKits(tx) {
  const found = await rows(
    tx,
    `SELECT k.id,k.name,k.description,i.equipment_item_id,i.quantity,e.name AS equipment_name,e.active
       FROM kits k LEFT JOIN kit_items i ON i.kit_id=k.id
       LEFT JOIN equipment_items e ON e.id=i.equipment_item_id
      ORDER BY k.name,e.name`
  );
  const kits2 = /* @__PURE__ */ new Map();
  for (const row of found) {
    const kit2 = kits2.get(row.id) ?? {
      id: row.id,
      name: row.name,
      description: row.description,
      items: []
    };
    kits2.set(row.id, kit2);
    if (row.equipment_item_id)
      kit2.items.push({
        equipmentItemId: row.equipment_item_id,
        name: row.equipment_name,
        quantity: Number(row.quantity),
        active: Boolean(row.active)
      });
  }
  return [...kits2.values()];
}
var publicItem = ({ equipmentItemId, name, quantity }) => ({
  equipmentItemId,
  name,
  quantity
});
async function listKits(env, pickupAt, returnAt) {
  const [kits2, stock] = await Promise.all([readKits(env.CLIENT), currentStock(env)]);
  return kits2.filter((kit2) => kit2.items.length).map((kit2) => ({
    ...kit2,
    items: kit2.items.map(publicItem),
    available: kit2.items.every(
      (item) => item.active && item.quantity <= freeUnits(stock, item.equipmentItemId, pickupAt, returnAt)
    )
  }));
}
var listBoardKits = (env) => readKits(env.CLIENT);
async function saveKit(env, actor, input, kitId) {
  const id2 = kitId ?? randomId("kit");
  await write(env, async (tx) => {
    if (kitId && !await one(tx, "SELECT id FROM kits WHERE id=?", [kitId]))
      throw new DomainError(404, "NOT_FOUND", "Kit not found.");
    if (await one(tx, "SELECT id FROM kits WHERE name=? COLLATE NOCASE AND id<>?", [input.name, id2]))
      throw new DomainError(409, "CONFLICT", "Another kit already has this name.");
    const ids = input.items.map((item) => item.equipmentItemId);
    if (new Set(ids).size !== ids.length)
      throw new DomainError(400, "VALIDATION", "Each item can appear only once in a kit.");
    for (const equipmentId of ids)
      if (!await one(tx, "SELECT id FROM equipment_items WHERE id=?", [equipmentId]))
        throw new DomainError(400, "VALIDATION", "One of the items no longer exists.");
    const now = Date.now();
    await tx.execute({
      sql: `INSERT INTO kits(id,name,description,created_at,updated_at) VALUES(?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,updated_at=excluded.updated_at`,
      args: [id2, input.name, input.description, now, now]
    });
    await tx.execute({ sql: "DELETE FROM kit_items WHERE kit_id=?", args: [id2] });
    for (const item of input.items)
      await tx.execute({
        sql: "INSERT INTO kit_items(kit_id,equipment_item_id,quantity) VALUES(?,?,?)",
        args: [id2, item.equipmentItemId, item.quantity]
      });
    await audit(tx, actor.id, "KIT", id2, kitId ? "KIT_UPDATED" : "KIT_CREATED", {
      name: input.name
    });
  });
  return { id: id2 };
}
async function deleteKit(env, actor, kitId) {
  return write(env, async (tx) => {
    const kit2 = await one(tx, "SELECT name FROM kits WHERE id=?", [kitId]);
    if (!kit2) throw new DomainError(404, "NOT_FOUND", "Kit not found.");
    await tx.execute({ sql: "DELETE FROM kits WHERE id=?", args: [kitId] });
    await audit(tx, actor.id, "KIT", kitId, "KIT_DELETED", { name: kit2.name });
    return { ok: true };
  });
}

// src/worker/routes/kits.ts
var kit = z8.object({
  name: z8.string().trim().min(1).max(80),
  description: z8.string().trim().max(200).default(""),
  items: selectionItems
}).strict();
var message = "Give the kit a name and at least one item.";
var kitRoutes = new Hono8().get("/api/v1/kits", async (c) => {
  const { pickupAt, returnAt } = intervalFromQuery(new URL(c.req.url).searchParams);
  return c.json(await listKits(c.env, pickupAt, returnAt));
}).get("/api/v1/board/kits", async (c) => c.json(await listBoardKits(c.env))).post(
  "/api/v1/board/kits",
  async (c) => c.json(await saveKit(c.env, c.get("actor"), await readBody(c.req, kit, message)), 201)
).put(
  "/api/v1/board/kits/:id",
  async (c) => c.json(
    await saveKit(c.env, c.get("actor"), await readBody(c.req, kit, message), c.req.param("id"))
  )
).delete(
  "/api/v1/board/kits/:id",
  async (c) => c.json(await deleteKit(c.env, c.get("actor"), c.req.param("id")))
);

// src/worker/routes/notifications.ts
import { Hono as Hono9 } from "hono";
import { and as and2, desc, eq as eq3 } from "drizzle-orm";
var notificationRoutes = new Hono9();
notificationRoutes.use("/api/v1/notifications", requireAccount);
notificationRoutes.use("/api/v1/notifications/*", requireAccount);
notificationRoutes.get("/api/v1/notifications", async (c) => {
  const actor = c.get("actor");
  const { offset, limit: limit2 } = pagination(
    Number(c.req.query("offset") ?? 0),
    Number(c.req.query("limit") ?? 100)
  );
  const notifications2 = await c.env.DB.select({
    id: schema_exports.notifications.id,
    type: schema_exports.notifications.type,
    title: schema_exports.notifications.title,
    message: schema_exports.notifications.message,
    reservationId: schema_exports.notifications.reservationId,
    readAt: schema_exports.notifications.readAt,
    createdAt: schema_exports.notifications.createdAt
  }).from(schema_exports.notifications).where(eq3(schema_exports.notifications.userId, actor.id)).orderBy(desc(schema_exports.notifications.createdAt)).offset(offset).limit(limit2);
  return c.json(notifications2);
});
notificationRoutes.get("/api/v1/notifications/summary", async (c) => {
  const actor = c.get("actor");
  const rows2 = await c.env.CLIENT.execute({
    sql: "SELECT COUNT(*) AS total, SUM(CASE WHEN read_at IS NULL THEN 1 ELSE 0 END) AS unread FROM notifications WHERE user_id=?",
    args: [actor.id]
  });
  const row = rows2.rows[0];
  return c.json({
    total: Number(row?.total ?? 0),
    unread: Number(row?.unread ?? 0)
  });
});
notificationRoutes.post("/api/v1/notifications/refresh", async (c) => {
  const actor = c.get("actor");
  const created = actor.role === "USER" ? await refreshReturnNotificationsForUser(c.env, actor.id) : 0;
  return c.json({ ok: true, notificationsCreated: created });
});
notificationRoutes.patch("/api/v1/notifications/read-all", async (c) => {
  const actor = c.get("actor");
  const result = await c.env.CLIENT.execute({
    sql: "UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL",
    args: [Date.now(), actor.id]
  });
  return c.json({ ok: true, changes: result.rowsAffected });
});
notificationRoutes.patch("/api/v1/notifications/:id/read", async (c) => {
  const actor = c.get("actor");
  const result = await c.env.DB.update(schema_exports.notifications).set({ readAt: Date.now() }).where(
    and2(eq3(schema_exports.notifications.id, c.req.param("id")), eq3(schema_exports.notifications.userId, actor.id))
  );
  return c.json({ ok: true, changes: result.rowsAffected });
});

// src/worker/routes/pulse.ts
import { Hono as Hono10 } from "hono";
var pulseRoutes = new Hono10().get(
  "/api/v1/pulse",
  requireAccount,
  async (c) => {
    const { id: id2, role } = c.get("actor");
    const row = await one(
      c.env.CLIENT,
      role === "USER" ? `SELECT (SELECT COUNT(*)||'.'||IFNULL(MAX(updated_at),0) FROM reservations WHERE requested_by_user_id=?1)
          ||'.'||(SELECT IFNULL(MAX(ra.updated_at),0) FROM reservation_assets ra
            JOIN reservations r ON r.id=ra.reservation_id WHERE r.requested_by_user_id=?1)
          ||'.'||(SELECT IFNULL(MAX(created_at),0) FROM notifications WHERE user_id=?1) AS version` : `SELECT (SELECT IFNULL(MAX(rowid),0) FROM audit_events)
          ||'.'||(SELECT IFNULL(MAX(created_at),0) FROM notifications WHERE user_id=?1) AS version`,
      [id2]
    );
    return c.json({ version: row.version });
  }
);

// src/worker/routes/push.ts
import { Hono as Hono11 } from "hono";
import { z as z9 } from "zod";
var endpoint = z9.string().url().max(2e3);
var pushRoutes = new Hono11().use("/api/v1/push/*", requireAccount).get("/api/v1/push/key", (c) => c.json({ publicKey: pushPublicKey(c.env) })).post("/api/v1/push/subscription", async (c) => {
  const subscription = await readBody(
    c.req,
    z9.object({
      endpoint,
      keys: z9.object({ p256dh: z9.string().min(1).max(200), auth: z9.string().min(1).max(100) })
    }),
    "This browser's notifications are not supported."
  );
  await savePushSubscription(c.env, c.get("actor").id, subscription);
  return c.json({ ok: true }, 201);
}).delete("/api/v1/push/subscription", async (c) => {
  const body = await readBody(c.req, z9.object({ endpoint }), "Unknown phone.");
  await removePushSubscription(c.env, c.get("actor").id, body.endpoint);
  return c.json({ ok: true });
});

// src/worker/routes/reservations.ts
import { Hono as Hono12 } from "hono";
import { z as z10 } from "zod";
var reservationRoutes = new Hono12();
var createReservationSchema = z10.object({
  borrowerType: z10.literal("PERSON").optional(),
  pickupAt: isoTime,
  returnAt: isoTime,
  note: z10.string().max(500).optional(),
  items: selectionItems
}).strict();
reservationRoutes.get(
  "/api/v1/reservations",
  async (c) => c.json(
    await listReservations(c.env, c.get("actor").id, pagination(Number(c.req.query("offset") ?? 0)))
  )
);
reservationRoutes.post("/api/v1/reservations", async (c) => {
  const parsed = createReservationSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(
      c,
      400,
      "VALIDATION",
      parsed.error.issues[0]?.message ?? "Check the reservation details."
    );
  const reservation = await createReservation(c.env, c.get("actor"), {
    ...parsed.data,
    pickupAt: Date.parse(parsed.data.pickupAt),
    returnAt: Date.parse(parsed.data.returnAt)
  });
  return c.json(reservation, 201);
});
reservationRoutes.get("/api/v1/reservations/:id", async (c) => {
  const reservation = await getReservation(c.env, c.req.param("id"));
  if (!reservation || reservation.requestedBy.id !== c.get("actor").id)
    return jsonError(c, 404, "NOT_FOUND", "Reservation not found.");
  return c.json(reservation);
});
reservationRoutes.delete("/api/v1/reservations/:id", async (c) => {
  const force = c.req.query("force") === "true";
  if (force) {
    const res = await getReservation(c.env, c.req.param("id"));
    if (!res || res.requestedBy.id !== c.get("actor").id) {
      return jsonError(c, 404, "NOT_FOUND", "Reservation not found.");
    }
    if (res.status !== "PENDING") {
      return jsonError(
        c,
        400,
        "BAD_REQUEST",
        "Only pending reservation requests can be force deleted."
      );
    }
    return c.json(await forceDeleteReservation(c.env, c.get("actor"), c.req.param("id")));
  }
  return c.json(await cancelReservation(c.env, c.get("actor"), c.req.param("id")));
});

// src/worker/routes/users.ts
import { Hono as Hono13 } from "hono";
import { z as z11 } from "zod";
import { and as and3, asc as asc3, eq as eq4, inArray } from "drizzle-orm";
import { hashPassword as hashPassword2 } from "better-auth/crypto";
var userRoutes = new Hono13();
userRoutes.get("/api/v1/board/users", requireSuperadmin, async (c) => {
  const users = await c.env.DB.select({
    id: schema_exports.authUsers.id,
    name: schema_exports.authUsers.name,
    email: schema_exports.authUsers.email,
    role: schema_exports.authUsers.role,
    disabledAt: schema_exports.authUsers.disabledAt,
    emailVerified: schema_exports.authUsers.emailVerified,
    createdAt: schema_exports.authUsers.createdAt
  }).from(schema_exports.authUsers).orderBy(asc3(schema_exports.authUsers.name), asc3(schema_exports.authUsers.id)).limit(100).offset(pagination(Number(c.req.query("offset") ?? 0)).offset);
  return c.json(users);
});
userRoutes.post("/api/v1/board/users", requireSuperadmin, async (c) => {
  const parsed = z11.object({
    name: z11.string().trim().min(1).max(120),
    email: z11.string().trim().email().max(320),
    role: z11.enum(["BOARD", "SUPERADMIN"]).default("BOARD"),
    password: z11.string().min(12).max(128)
  }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(
      c,
      400,
      "VALIDATION",
      parsed.error.issues[0]?.message ?? "Enter a name, email, password (min 12 chars), and role."
    );
  const weak = passwordProblem(parsed.data.password, parsed.data);
  if (weak) return jsonError(c, 400, "VALIDATION", weak);
  const passwordHash = await hashPassword2(parsed.data.password);
  const userId = randomId("user");
  const timestamp = Date.now();
  try {
    await write(c.env, async (tx) => {
      const existing = await one(tx, "SELECT id FROM user WHERE email = ?", [
        parsed.data.email.toLowerCase()
      ]);
      if (existing)
        throw new DomainError(
          409,
          "RESERVATION_CONFLICT",
          "An account with that email already exists."
        );
      await tx.execute({
        sql: "INSERT INTO user(id,name,email,emailVerified,role,createdAt,updatedAt) VALUES(?,?,?,1,?,?,?)",
        args: [
          userId,
          parsed.data.name,
          parsed.data.email.toLowerCase(),
          parsed.data.role,
          timestamp,
          timestamp
        ]
      });
      await tx.execute({
        sql: "INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?)",
        args: [
          randomId("account"),
          userId,
          "credential",
          userId,
          passwordHash,
          timestamp,
          timestamp
        ]
      });
      await tx.execute({
        sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
        args: [
          randomId("audit"),
          c.get("actor").id,
          "USER",
          userId,
          "USER_CREATED",
          timestamp,
          JSON.stringify({ role: parsed.data.role, email: parsed.data.email.toLowerCase() })
        ]
      });
    });
  } catch (error) {
    if (error instanceof DomainError) return jsonError(c, error.status, error.code, error.message);
    throw error;
  }
  return c.json(
    {
      id: userId,
      name: parsed.data.name,
      email: parsed.data.email.toLowerCase(),
      role: parsed.data.role,
      emailVerified: true
    },
    201
  );
});
userRoutes.put("/api/v1/board/users/:id/password", requireSuperadmin, async (c) => {
  const parsed = z11.object({ password: z11.string().min(12).max(128) }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(c, 400, "VALIDATION", "Password must be at least 12 characters.");
  const targetId = c.req.param("id");
  const user = await c.env.DB.select({
    id: schema_exports.authUsers.id,
    name: schema_exports.authUsers.name,
    email: schema_exports.authUsers.email
  }).from(schema_exports.authUsers).where(eq4(schema_exports.authUsers.id, targetId)).limit(1);
  if (!user[0]) return jsonError(c, 404, "NOT_FOUND", "Account not found.");
  const weak = passwordProblem(parsed.data.password, user[0]);
  if (weak) return jsonError(c, 400, "VALIDATION", weak);
  const passwordHash = await hashPassword2(parsed.data.password);
  await write(c.env, async (tx) => {
    const acct = await tx.execute({
      sql: "SELECT id FROM account WHERE userId=? AND providerId='credential' LIMIT 1",
      args: [targetId]
    });
    if (acct.rows.length > 0) {
      await tx.execute({
        sql: "UPDATE account SET password=?,updatedAt=? WHERE userId=? AND providerId='credential'",
        args: [passwordHash, Date.now(), targetId]
      });
    } else {
      await tx.execute({
        sql: "INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?)",
        args: [
          randomId("account"),
          targetId,
          // accountId must equal userId for credential provider
          "credential",
          targetId,
          passwordHash,
          Date.now(),
          Date.now()
        ]
      });
    }
    await tx.execute({ sql: "DELETE FROM session WHERE userId=?", args: [targetId] });
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
      args: [
        randomId("audit"),
        c.get("actor").id,
        "USER",
        targetId,
        "PASSWORD_RESET",
        Date.now(),
        "{}"
      ]
    });
  });
  return c.json({ ok: true });
});
userRoutes.patch("/api/v1/board/users/:id/role", requireSuperadmin, async (c) => {
  const parsed = z11.object({ role: z11.enum(["USER", "BOARD", "SUPERADMIN"]) }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return jsonError(c, 400, "VALIDATION", "Choose a valid account role.");
  const targetId = c.req.param("id");
  if (targetId === c.get("actor").id && parsed.data.role !== "SUPERADMIN")
    return jsonError(
      c,
      409,
      "RESERVATION_CONFLICT",
      "You cannot remove your own superadmin access."
    );
  const result = await write(c.env, async (tx) => {
    const previous = await one(tx, "SELECT role FROM user WHERE id=?", [
      targetId
    ]);
    if (!previous) throw new DomainError(404, "NOT_FOUND", "Account not found.");
    if (previous.role === parsed.data.role) return { signedOut: false, passwordNeeded: false };
    await tx.execute({
      sql: "UPDATE user SET role=?,updatedAt=? WHERE id=?",
      args: [parsed.data.role, Date.now(), targetId]
    });
    await tx.execute({ sql: "DELETE FROM session WHERE userId=?", args: [targetId] });
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
      args: [
        randomId("audit"),
        c.get("actor").id,
        "USER",
        targetId,
        "ROLE_CHANGED",
        Date.now(),
        JSON.stringify({ before: previous.role, after: parsed.data.role })
      ]
    });
    const credential = await one(
      tx,
      "SELECT id FROM account WHERE userId=? AND providerId='credential' AND password IS NOT NULL LIMIT 1",
      [targetId]
    );
    return { signedOut: true, passwordNeeded: parsed.data.role !== "USER" && !credential };
  });
  return c.json({ ok: true, role: parsed.data.role, ...result });
});
userRoutes.patch("/api/v1/board/users/:id/access", requireSuperadmin, async (c) => {
  const parsed = z11.object({ enabled: z11.boolean() }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return jsonError(c, 400, "VALIDATION", "Choose whether access is enabled.");
  const targetId = c.req.param("id");
  if (targetId === c.get("actor").id && !parsed.data.enabled) {
    return jsonError(c, 409, "RESERVATION_CONFLICT", "You cannot disable your own access.");
  }
  const user = await c.env.DB.select({ id: schema_exports.authUsers.id }).from(schema_exports.authUsers).where(eq4(schema_exports.authUsers.id, targetId)).limit(1);
  if (!user[0]) return jsonError(c, 404, "NOT_FOUND", "Account not found.");
  const now = Date.now();
  await write(c.env, async (tx) => {
    if (parsed.data.enabled) {
      await tx.execute({
        sql: "UPDATE user SET disabled_at=NULL, updatedAt=? WHERE id=?",
        args: [now, targetId]
      });
    } else {
      await tx.execute({
        sql: "UPDATE user SET disabled_at=?, updatedAt=? WHERE id=?",
        args: [now, now, targetId]
      });
      await tx.execute({
        sql: "DELETE FROM session WHERE userId=?",
        args: [targetId]
      });
    }
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
      args: [
        randomId("audit"),
        c.get("actor").id,
        "USER",
        targetId,
        parsed.data.enabled ? "USER_ACCESS_ENABLED" : "USER_ACCESS_DISABLED",
        now,
        JSON.stringify({ enabled: parsed.data.enabled })
      ]
    });
  });
  return c.json({ ok: true, enabled: parsed.data.enabled });
});
userRoutes.delete("/api/v1/board/users/:id", requireSuperadmin, async (c) => {
  const targetId = c.req.param("id");
  if (targetId === c.get("actor").id) {
    return jsonError(c, 400, "BAD_REQUEST", "You cannot delete your own account.");
  }
  const existing = await c.env.DB.select().from(schema_exports.authUsers).where(eq4(schema_exports.authUsers.id, targetId)).limit(1);
  if (!existing[0]) return jsonError(c, 404, "NOT_FOUND", "Account not found.");
  const activeRes = await c.env.DB.select({ id: schema_exports.reservations.id }).from(schema_exports.reservations).where(
    and3(
      eq4(schema_exports.reservations.requestedByUserId, targetId),
      inArray(schema_exports.reservations.status, ["PENDING", "APPROVED"])
    )
  ).limit(1);
  if (activeRes.length > 0) {
    return jsonError(
      c,
      409,
      "ACTIVE_RESERVATIONS",
      "Cannot delete a user with active or pending reservations."
    );
  }
  const historicalPickup = await c.env.CLIENT.execute({
    sql: `SELECT 1 FROM reservation_assets ra
          JOIN reservations r ON r.id = ra.reservation_id
          WHERE (r.requested_by_user_id = ? OR r.borrower_user_id = ?)
            AND ra.actual_pickup_at IS NOT NULL
          LIMIT 1`,
    args: [targetId, targetId]
  });
  if (historicalPickup.rows.length > 0) {
    return jsonError(
      c,
      409,
      "HISTORICAL_DATA",
      "Historical users with borrowing records cannot be deleted. Disable access instead."
    );
  }
  return c.json(
    await write(c.env, async (tx) => {
      await tx.execute({ sql: "DELETE FROM notifications WHERE user_id=?", args: [targetId] });
      const staffHistory = await tx.execute({
        sql: "SELECT 1 FROM reservations WHERE approved_by_user_id=? UNION ALL SELECT 1 FROM reservation_assets WHERE checked_out_by_user_id=? OR checked_in_by_user_id=? LIMIT 1",
        args: [targetId, targetId, targetId]
      });
      if (staffHistory.rows.length) {
        await tx.execute({
          sql: "UPDATE user SET disabled_at=?,updatedAt=? WHERE id=?",
          args: [Date.now(), Date.now(), targetId]
        });
        await tx.execute({ sql: "DELETE FROM session WHERE userId=?", args: [targetId] });
        await tx.execute({ sql: "DELETE FROM account WHERE userId=?", args: [targetId] });
        await tx.execute({
          sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,'USER',?,'USER_ACCESS_DISABLED',?,'{}')",
          args: [randomId("audit"), c.get("actor").id, targetId, Date.now()]
        });
        return { ok: true, disabled: true };
      }
      const userReservations = await tx.execute({
        sql: "SELECT id FROM reservations WHERE requested_by_user_id=? OR borrower_user_id=?",
        args: [targetId, targetId]
      });
      for (const r of userReservations.rows) {
        await tx.execute({
          sql: "DELETE FROM reservation_assets WHERE reservation_id=?",
          args: [r.id]
        });
        await tx.execute({
          sql: "DELETE FROM reservation_lines WHERE reservation_id=?",
          args: [r.id]
        });
        await tx.execute({
          sql: "DELETE FROM reservations WHERE id=?",
          args: [r.id]
        });
      }
      await tx.execute({ sql: "DELETE FROM session WHERE userId=?", args: [targetId] });
      await tx.execute({ sql: "DELETE FROM account WHERE userId=?", args: [targetId] });
      const hasAudit = await tx.execute({
        sql: "SELECT id FROM audit_events WHERE actor_user_id=? LIMIT 1",
        args: [targetId]
      });
      if (hasAudit.rows.length > 0) {
        await tx.execute({
          sql: "UPDATE user SET name='Deleted User', email=?, phone=NULL, role='USER', emailVerified=0, updatedAt=? WHERE id=?",
          args: [`disabled_${targetId}@deleted.local`, Date.now(), targetId]
        });
      } else {
        await tx.execute({ sql: "DELETE FROM user WHERE id=?", args: [targetId] });
      }
      await tx.execute({
        sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
        args: [
          randomId("audit"),
          c.get("actor").id,
          "USER",
          targetId,
          "USER_DELETED",
          Date.now(),
          JSON.stringify({
            email: existing[0].email,
            name: existing[0].name,
            role: existing[0].role
          })
        ]
      });
      return { ok: true };
    })
  );
});

// src/worker/index.ts
var app = new Hono14();
app.use("*", requestId({ limitLength: 64 }));
app.use(
  "*",
  secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    strictTransportSecurity: "max-age=31536000; includeSubDomains",
    referrerPolicy: "no-referrer",
    xFrameOptions: "DENY",
    permissionsPolicy: { camera: [], microphone: [], geolocation: [] }
  })
);
var flooding = createFloodGuard();
var limitBody = (maxSize) => bodyLimit({
  maxSize,
  onError: (c) => jsonError(c, 413, "BODY_TOO_LARGE", "Request body is too large.")
});
var smallBody = limitBody(64 * 1024);
var photoBody = limitBody(64 * 1024 + MAX_PHOTO_TEXT);
app.use("/api/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  if (flooding(clientIp(c), c.env.API_RATE_LIMIT_PER_MINUTE))
    return jsonError(c, 429, "RATE_LIMITED", "Too many requests. Try again shortly.");
  await next();
});
app.use("/api/*", sameOrigin);
app.use("/api/v1/board/reservations/:id/record", requireBoard, photoBody);
app.use(
  "/api/*",
  (c, next) => /^\/api\/v1\/board\/reservations\/[^/]+\/record$/.test(c.req.path) ? next() : smallBody(c, next)
);
app.onError((error, c) => {
  if (error instanceof DomainError) return jsonError(c, error.status, error.code, error.message);
  console.error("request_failed", {
    requestId: c.get("requestId"),
    type: error.name,
    message: error.message
  });
  return jsonError(c, 500, "INTERNAL", "The request could not be completed.");
});
app.get("/api/health", async (c) => {
  await c.env.CLIENT.execute("SELECT 1");
  return c.json({ status: "ok" });
});
app.get("/api/cron/return-reminders", async (c) => {
  if (!c.env.CRON_SECRET)
    return jsonError(c, 503, "CRON_NOT_CONFIGURED", "The reminder job is not configured.");
  if (!safeEqual(c.req.header("Authorization") ?? "", `Bearer ${c.env.CRON_SECRET}`))
    return jsonError(c, 401, "UNAUTHENTICATED", "Invalid cron authorization.");
  return c.json(await runReservationMaintenance(c.env));
});
app.route("/", authRoutes);
app.route("/", catalogueRoutes);
app.use("/api/v1/reservations/*", requireUser);
app.use("/api/v1/board/*", requireBoard);
app.route("/", reservationRoutes);
app.route("/", notificationRoutes);
app.route("/", pulseRoutes);
app.route("/", pushRoutes);
app.route("/", extensionRoutes);
app.route("/", kitRoutes);
app.route("/", insightRoutes);
app.route("/", boardReservationRoutes);
app.route("/", inventoryRoutes);
app.route("/", chapterRoutes);
app.route("/", userRoutes);
app.notFound((c) => jsonError(c, 404, "NOT_FOUND", "API endpoint not found."));

// src/worker/runtime-env.ts
var cachedUrl;
var cachedToken;
var cachedClient;
var cachedDatabase;
function database(url, authToken) {
  if (!cachedClient || cachedUrl !== url || cachedToken !== authToken) {
    cachedClient?.close();
    cachedUrl = url;
    cachedToken = authToken;
    cachedClient = createLibSqlClient(url, authToken);
    cachedDatabase = createDatabase(cachedClient);
  }
  return { CLIENT: cachedClient, DB: cachedDatabase };
}
function environmentOf(source) {
  const deployed = source.VERCEL_ENV;
  if (deployed === "production" || deployed === "preview") return deployed;
  if (source.NODE_ENV === "test") return "test";
  return source.NODE_ENV === "development" || deployed === "development" ? "development" : "production";
}
function assertSafe(source, secret) {
  const problems = [
    (/replace-with|changeme|example|secret-secret/i.test(secret) || new Set(secret).size < 12) && "BETTER_AUTH_SECRET is not random. Create one with: openssl rand -base64 48",
    source.CRON_SECRET && source.CRON_SECRET.length < 32 && "CRON_SECRET must have at least 32 characters.",
    source.CRON_SECRET === secret && "CRON_SECRET and BETTER_AUTH_SECRET must differ."
  ].filter(Boolean);
  if (problems.length) throw new Error(problems.join(" "));
}
async function createRuntimeEnv(source = process.env) {
  const url = source.TURSO_DATABASE_URL;
  const authToken = source.TURSO_AUTH_TOKEN;
  const secret = source.BETTER_AUTH_SECRET;
  const remoteDatabase = Boolean(url && !url.startsWith("file:"));
  if (!url || !secret || secret.length < 32 || remoteDatabase && !authToken) {
    throw new Error(
      "Set TURSO_DATABASE_URL, BETTER_AUTH_SECRET (32+ characters), and a remote TURSO_AUTH_TOKEN."
    );
  }
  if (/ieee[-_]?ras[-_]?insat/i.test(url))
    throw new Error("The reservation app refuses to connect to the RAS database.");
  const environment = environmentOf(source);
  if (environment === "production" || environment === "preview") assertSafe(source, secret);
  let origin = source.APP_ORIGIN;
  if (environment === "production" && !origin) {
    const host = source.VERCEL_PROJECT_PRODUCTION_URL ?? source.VERCEL_URL;
    if (!host)
      throw new Error("APP_ORIGIN must be set to the separate IEEE INSAT SB application origin.");
    origin = `https://${host}`;
  }
  return {
    ...database(url, authToken),
    APP_ORIGIN: origin,
    ENVIRONMENT: environment,
    BETTER_AUTH_SECRET: secret,
    BREVO_API_KEY: source.BREVO_API_KEY,
    BREVO_SENDER_EMAIL: source.BREVO_SENDER_EMAIL,
    BREVO_SENDER_NAME: source.BREVO_SENDER_NAME,
    CRON_SECRET: source.CRON_SECRET,
    VAPID_PUBLIC_KEY: source.VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY: source.VAPID_PRIVATE_KEY,
    VERCEL_URL: source.VERCEL_URL,
    VERCEL_PROJECT_PRODUCTION_URL: source.VERCEL_PROJECT_PRODUCTION_URL,
    API_RATE_LIMIT_PER_MINUTE: 3e3,
    AUTH_RATE_LIMIT_PER_MINUTE: 10,
    STAFF_CODE_OFF: source.STAFF_SIGN_IN_CODE === "off",
    // Tests change the database behind the server's back, so nothing is remembered there.
    STOCK_CACHE_MS: environment === "test" ? 0 : 5e3
  };
}

// src/worker/serverless.ts
var handler = getRequestListener((incomingRequest) => {
  const host = incomingRequest.headers.get("x-forwarded-host") || incomingRequest.headers.get("host") || "localhost";
  const proto = incomingRequest.headers.get("x-forwarded-proto") || (host.includes("localhost") ? "http" : "https");
  const requestUrl = new URL(incomingRequest.url ?? "/", `${proto}://${host}`);
  const rewrittenPath = requestUrl.searchParams.get("__api_path");
  requestUrl.searchParams.delete("__api_path");
  if (rewrittenPath !== null) requestUrl.pathname = `/api/${rewrittenPath}`;
  if (!["localhost", "127.0.0.1"].includes(requestUrl.hostname)) {
    requestUrl.protocol = "https:";
  }
  const headers = new Headers(incomingRequest.headers);
  const clientIp2 = incomingRequest.headers.get("x-vercel-forwarded-for") ?? incomingRequest.headers.get("x-forwarded-for");
  headers.set(CLIENT_IP_HEADER, clientIp2?.split(",", 1)[0]?.trim() || "unknown");
  const init = {
    method: incomingRequest.method,
    headers,
    redirect: incomingRequest.redirect
  };
  if (incomingRequest.method !== "GET" && incomingRequest.method !== "HEAD" && incomingRequest.body) {
    Object.assign(init, { body: incomingRequest.body, duplex: "half" });
  }
  return createRuntimeEnv().then((env) => app.fetch(new Request(requestUrl, init), env));
});
var serverless_default = handler;
export {
  serverless_default as default
};
