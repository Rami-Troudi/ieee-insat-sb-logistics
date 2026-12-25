import type { BorrowerHistory, ExtensionDTO, ReservationDTO } from "../shared/contracts";
import { PICKUP_GRACE_MS, pagination } from "../shared/contracts";
export type { ReservationDTO } from "../shared/contracts";
import { DateTime } from "luxon";
import type { Client, InArgs, InStatement, ResultSet } from "@libsql/client";
import type { Env, CurrentUser } from "./env";
import { DomainError } from "./security";
import { closeExtension, latestExtensions } from "./extensions";
import { reportDamage, type DamagedUnit, type DamageInput } from "./damage";
import { borrowerHistories } from "./insights";
import { isImportant } from "./notification-types";
import { deliverPushNotifications } from "./push";
import { availableQuantity, currentStock, forgetStock, freeUnits, loadStock } from "./stock";

export const DISPLAY_TIME_ZONE = "Africa/Tunis";
const DUPLICATE_SCAN_WINDOW_MS = 3_000;
const MAX_WAITING_REQUESTS = 5;
const MAX_REQUESTS_PER_DAY = 20;
const id = (prefix: string) => `${prefix}_${crypto.randomUUID()}`;
const opaqueToken = () =>
  [...crypto.getRandomValues(new Uint8Array(32))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

type WriteTransaction = Awaited<ReturnType<Client["transaction"]>>;
export type SqlExecutor = Pick<WriteTransaction, "execute">;
type SqlArg = string | number | boolean | bigint | Uint8Array | null;

export async function rows<T>(
  executor: SqlExecutor,
  sql: string,
  args: SqlArg[] = []
): Promise<T[]> {
  const result: ResultSet = await executor.execute({ sql, args: args as InArgs } as InStatement);
  return result.rows as unknown as T[];
}

export async function one<T>(executor: SqlExecutor, sql: string, args: SqlArg[] = []) {
  return (await rows<T>(executor, sql, args))[0] ?? null;
}

export async function write<T>(env: Env, operation: (transaction: WriteTransaction) => Promise<T>) {
  const transaction = await env.CLIENT.transaction("write");
  try {
    const result = await operation(transaction);
    await transaction.commit();
    forgetStock(env);
    return result;
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    throw error;
  } finally {
    transaction.close();
  }
}

export function audit(
  tx: SqlExecutor,
  actorId: string,
  entityType: string,
  entityId: string,
  action: string,
  data: unknown = {}
) {
  return tx.execute({
    sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
    args: [id("audit"), actorId, entityType, entityId, action, Date.now(), JSON.stringify(data)],
  });
}

function auditSystem(
  tx: SqlExecutor,
  entityType: string,
  entityId: string,
  action: string,
  data: unknown = {}
) {
  return tx.execute({
    sql: "INSERT INTO audit_events(id,actor_user_id,actor_type,actor_id,entity_type,entity_id,action,created_at,data) VALUES(?,NULL,'SYSTEM','reservation-maintenance',?,?,?,?,?)",
    args: [id("audit"), entityType, entityId, action, Date.now(), JSON.stringify(data)],
  });
}

/** Three statements however many people are told, because each one is a trip to the database. */
async function tell(
  tx: SqlExecutor,
  recipients: { where: string; args: SqlArg[] },
  type: string,
  title: string,
  message: string,
  reservationId: string | null
) {
  // Every notification of this event starts with the same id, followed by the person's.
  const event = id("notification");
  await tx.execute({
    sql: `INSERT INTO notifications(id,user_id,type,title,message,reservation_id,created_at)
          SELECT ?||':'||id,id,?,?,?,?,? FROM user WHERE ${recipients.where}`,
    args: [event, type, title, message, reservationId, Date.now(), ...recipients.args],
  });
  if (!isImportant(type)) return;
  const sent = "id>=? AND id<?";
  const range = [`${event}:`, `${event};`];
  await tx.execute({
    sql: `INSERT INTO notification_emails(notification_id,status,attempts,next_attempt_at)
          SELECT id,'PENDING',0,0 FROM notifications WHERE ${sent}`,
    args: range,
  });
  await tx.execute({
    sql: `INSERT INTO notification_pushes(notification_id,subscription_id)
          SELECT n.id,s.id FROM notifications n JOIN push_subscriptions s ON s.user_id=n.user_id
           WHERE n.${sent.replace("AND id", "AND n.id")}`,
    args: range,
  });
}

export const notify = (
  tx: SqlExecutor,
  userId: string,
  type: string,
  title: string,
  message: string,
  reservationId: string | null = null
) => tell(tx, { where: "id=?", args: [userId] }, type, title, message, reservationId);

export const notifyBoard = (
  tx: SqlExecutor,
  type: string,
  title: string,
  message: string,
  reservationId: string
) =>
  tell(
    tx,
    { where: "role IN ('BOARD','SUPERADMIN') AND disabled_at IS NULL", args: [] },
    type,
    title,
    message,
    reservationId
  );

export async function describeLines(tx: SqlExecutor, reservationId: string) {
  const lines = await rows<{ name: string; quantity: number }>(
    tx,
    "SELECT e.name,l.quantity FROM reservation_lines l JOIN equipment_items e ON e.id=l.equipment_item_id WHERE l.reservation_id=? ORDER BY e.name",
    [reservationId]
  );
  return lines.map((line) => `${Number(line.quantity)} × ${line.name}`).join(", ");
}

export const shortTime = (timestamp: number) =>
  DateTime.fromMillis(timestamp, { zone: DISPLAY_TIME_ZONE }).toFormat("ccc, d LLL 'at' HH:mm");

interface AvailableAsset {
  id: string;
  asset_code: string;
  serial_number: string | null;
  state: "AVAILABLE" | "RESERVED";
}

export async function findAvailableAssets(
  executor: SqlExecutor,
  equipmentItemId: string,
  pickupAt: number,
  returnAt: number
): Promise<AvailableAsset[]> {
  return rows<AvailableAsset>(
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

/** Usable units, and the most that approved and late loans need at the same time. */
export async function capacityAndDemand(tx: SqlExecutor, equipmentItemId: string) {
  const { units, loans } = (await loadStock(tx, equipmentItemId)).get(equipmentItemId) ?? {
    units: 0,
    loans: [],
  };
  const now = Date.now();
  const events: Array<{ time: number; delta: number }> = [];
  let lateUnits = 0;
  for (const loan of loans) {
    if (loan.returnAt <= now) {
      // Late units have no known return date, so they stay missing from now on.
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

export async function assertCanReduceCapacity(
  tx: SqlExecutor,
  equipmentItemId: string,
  reductionCount: number,
  actionDescription: string
) {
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

async function checkQuantities(
  tx: SqlExecutor,
  reservationId: string,
  pickupAt: number,
  returnAt: number
) {
  const lines = await rows<{ equipment_item_id: string; quantity: number }>(
    tx,
    "SELECT equipment_item_id,quantity FROM reservation_lines WHERE reservation_id=?",
    [reservationId]
  );
  for (const line of lines) {
    if (
      (await availableQuantity(tx, line.equipment_item_id, pickupAt, returnAt, reservationId)) <
      Number(line.quantity)
    )
      throw new DomainError(
        409,
        "RESERVATION_CONFLICT",
        "The requested equipment quantity is no longer available for this window."
      );
  }
}

export interface CatalogueItem {
  id: string;
  name: string;
  description: string;
  category: string;
  imageUrl: string | null;
  available: boolean;
}

export async function listCatalogue(env: Env, pickupAt: number, returnAt: number) {
  const [items, stock] = await Promise.all([
    rows<Omit<CatalogueItem, "available">>(
      env.CLIENT,
      "SELECT id,name,description,category,image_url AS imageUrl FROM equipment_items WHERE active=1 ORDER BY category,name"
    ),
    currentStock(env),
  ]);
  return items.map((item) => ({
    ...item,
    available: freeUnits(stock, item.id, pickupAt, returnAt) > 0,
  }));
}

/** Answers only yes/no so borrowers never receive the stock count. */
export async function checkSelection(
  env: Env,
  pickupAt: number,
  returnAt: number,
  items: Array<{ equipmentItemId: string; quantity: number }>
) {
  const stock = await currentStock(env);
  return items.map(({ equipmentItemId, quantity }) => {
    const free = freeUnits(stock, equipmentItemId, pickupAt, returnAt);
    return { equipmentItemId, available: quantity <= free, canAddMore: quantity < free };
  });
}

interface ReservationRow {
  id: string;
  requested_by_user_id: string;
  requester_name: string;
  requester_email: string;
  borrower_type: "PERSON" | "CHAPTER";
  borrower_user_id: string | null;
  chapter_id: string | null;
  borrower_name: string | null;
  chapter_name: string | null;
  pickup_at: number;
  return_at: number;
  note: string | null;
  status: "PENDING" | "APPROVED" | "DECLINED" | "CANCELLED" | "COMPLETED";
  created_at: number;
  decline_reason: string | null;
}

interface ReservationLineRow {
  id: string;
  equipment_item_id: string;
  equipment_name: string;
  quantity: number;
  asset_id: string | null;
  asset_code: string | null;
  asset_state: "RESERVED" | "BORROWED" | "RETURNED" | "RELEASED" | null;
  asset_state_now: string | null;
}

export async function finalizeReservationIfFinished(
  tx: SqlExecutor,
  reservationId: string,
  now = Date.now()
): Promise<boolean> {
  const reservation = await one<{
    id: string;
    status: string;
    return_at: number;
    total_requested: number;
    borrowed_count: number;
    returned_count: number;
    collected_count: number;
  }>(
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

  // 1. If all requested units were collected and all are returned -> COMPLETED immediately
  if (totalRequested > 0 && collectedCount === totalRequested && returnedCount === totalRequested) {
    shouldComplete = true;
  } else if (now >= returnAt && borrowedCount === 0 && collectedCount > 0) {
    await releaseUncollectedAssets(tx, reservationId, now);
    shouldComplete = true;
  }

  if (shouldComplete) {
    await tx.execute({
      sql: "UPDATE reservations SET status='COMPLETED', updated_at=? WHERE id=? AND status='APPROVED'",
      args: [now, reservationId],
    });
    return true;
  }

  return false;
}

async function releaseUncollectedAssets(tx: SqlExecutor, reservationId: string, now: number) {
  const reserved = await rows<{ asset_id: string }>(
    tx,
    "SELECT asset_id FROM reservation_assets WHERE reservation_id=? AND state='RESERVED'",
    [reservationId]
  );
  await tx.execute({
    sql: "UPDATE reservation_assets SET state='RELEASED',updated_at=? WHERE reservation_id=? AND state='RESERVED'",
    args: [now, reservationId],
  });
  for (const { asset_id } of reserved) {
    const other = await one<{ count: number }>(
      tx,
      "SELECT COUNT(*) AS count FROM reservation_assets WHERE asset_id=? AND state='RESERVED'",
      [asset_id]
    );
    if (!Number(other?.count ?? 0))
      await tx.execute({
        sql: "UPDATE assets SET state='AVAILABLE',updated_at=? WHERE id=? AND state='RESERVED'",
        args: [now, asset_id],
      });
  }
}

async function expireUncollectedReservationsTx(tx: SqlExecutor, now: number, deadline = Infinity) {
  const cutoff = now - PICKUP_GRACE_MS;
  const candidates = await rows<{
    id: string;
    requested_by_user_id: string;
    status: string;
  }>(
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
      args: [now, now, r.id],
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
      pickupClosedAt: now,
    });
    expiredCount++;
  }
  return expiredCount;
}

export async function expireUncollectedReservations(
  env: Env,
  now = Date.now(),
  deadline = Infinity
): Promise<number> {
  return write(env, (tx) => expireUncollectedReservationsTx(tx, now, deadline));
}

export async function reconcileExpiredReservations(
  env: Env,
  now = Date.now(),
  deadline = Infinity
) {
  await write(env, async (tx) => {
    await expireUncollectedReservationsTx(tx, now, deadline);
    const candidates = await rows<{ id: string }>(
      tx,
      "SELECT id FROM reservations WHERE status='APPROVED' AND NOT EXISTS (SELECT 1 FROM reservation_assets WHERE reservation_id=reservations.id AND state='BORROWED') AND (return_at<=? OR (SELECT COUNT(*) FROM reservation_assets WHERE reservation_id=reservations.id AND state='RETURNED')=(SELECT SUM(quantity) FROM reservation_lines WHERE reservation_id=reservations.id)) ORDER BY updated_at,id LIMIT 100",
      [now]
    );
    for (const { id } of candidates) {
      if (Date.now() >= deadline) break;
      await finalizeReservationIfFinished(tx, id, now);
    }
  });
}

export async function getReservation(
  env: Env,
  reservationId: string,
  includeAssets = false
): Promise<ReservationDTO | null> {
  return (await getReservations(env, [reservationId], includeAssets))[0] ?? null;
}

const NO_HISTORY: BorrowerHistory = { loans: 0, late: 0, damaged: 0 };

/** `includeAssets` is the Board's view: unit labels and the borrower's history. */
async function getReservations(
  env: Env,
  ids: string[],
  includeAssets = false
): Promise<ReservationDTO[]> {
  if (!ids.length) return [];
  const executor = env.CLIENT;
  const placeholders = ids.map(() => "?").join(",");
  const reservations = await rows<ReservationRow>(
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
  const lines = await rows<ReservationLineRow & { reservation_id: string }>(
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
  const grouped = new Map<string, ReservationLineRow[]>();
  for (const line of lines) {
    const group = grouped.get(line.reservation_id) ?? [];
    group.push(line);
    grouped.set(line.reservation_id, group);
  }
  const extensions = await latestExtensions(executor, ids);
  const histories = includeAssets
    ? await borrowerHistories(
        executor,
        reservations.map((reservation) => reservation.requested_by_user_id)
      )
    : null;
  const byId = new Map(reservations.map((reservation) => [reservation.id, reservation]));
  return ids.flatMap((id) => {
    const reservation = byId.get(id);
    if (!reservation) return [];
    const dto = reservationDto(
      reservation,
      grouped.get(id) ?? [],
      includeAssets,
      extensions.get(id) ?? null
    );
    if (histories)
      dto.borrowerHistory = histories.get(reservation.requested_by_user_id) ?? NO_HISTORY;
    return [dto];
  });
}

function reservationDto(
  reservation: ReservationRow,
  lineRows: ReservationLineRow[],
  includeAssets: boolean,
  extension: ExtensionDTO | null
): ReservationDTO {
  const grouped = new Map<string, ReservationDTO["items"][number]>();
  const assignmentStates: string[] = [];
  for (const line of lineRows) {
    let item = grouped.get(line.id);
    if (!item) {
      item = {
        lineId: line.id,
        equipmentItemId: line.equipment_item_id,
        name: line.equipment_name,
        quantity: Number(line.quantity),
        ...(includeAssets ? { assignedAssets: [] } : {}),
      };
      grouped.set(line.id, item);
    }
    if (line.asset_state) {
      assignmentStates.push(line.asset_state);
      if (includeAssets && line.asset_id && line.asset_code) {
        item.assignedAssets!.push({
          id: line.asset_id,
          assetCode: line.asset_code,
          state: line.asset_state,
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
  let derivedStatus: ReservationDTO["derivedStatus"] =
    reservation.status === "COMPLETED" ? "RETURNED" : reservation.status;
  if (borrowedCount > 0 && now > Number(reservation.return_at)) {
    derivedStatus = "OVERDUE";
  } else if (borrowedCount > 0 && returnedCount > 0) {
    derivedStatus = "PARTIALLY_RETURNED";
  } else if (borrowedCount > 0) {
    derivedStatus = "BORROWED";
  } else if (
    reservation.status === "APPROVED" &&
    now >= Number(reservation.return_at) &&
    borrowedCount === 0 &&
    collectedCount > 0
  ) {
    derivedStatus = "RETURNED";
  } else if (reservation.status === "COMPLETED") {
    derivedStatus = "RETURNED";
  }

  return {
    id: reservation.id,
    requestedBy: {
      id: reservation.requested_by_user_id,
      name: reservation.requester_name,
      email: reservation.requester_email,
    },
    borrower: {
      type: reservation.borrower_type,
      id:
        reservation.borrower_type === "PERSON"
          ? reservation.borrower_user_id!
          : reservation.chapter_id!,
      name:
        reservation.borrower_type === "PERSON"
          ? (reservation.borrower_name ?? reservation.requester_name)
          : (reservation.chapter_name ?? "Inactive chapter"),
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
    createdAt: new Date(Number(reservation.created_at)).toISOString(),
  };
}

export async function listReservations(
  env: Env,
  ownerId: string,
  options: { offset?: number; limit?: number } = {}
) {
  const { offset, limit } = pagination(options.offset, options.limit);
  const ids = await rows<{ id: string }>(
    env.CLIENT,
    "SELECT id FROM reservations WHERE requested_by_user_id=? ORDER BY pickup_at DESC,id LIMIT ? OFFSET ?",
    [ownerId, limit, offset]
  );
  return getReservations(
    env,
    ids.map(({ id }) => id)
  );
}

export async function listBoardReservations(
  env: Env,
  options: {
    offset?: number;
    limit?: number;
    start?: number;
    end?: number;
    /** Open: still needs the Board. Past: finished, declined or cancelled, newest first. */
    state?: "open" | "past";
  } = {}
) {
  const { limit, offset } = pagination(options.offset, options.limit);
  const conditions: string[] = [];
  const args: (string | number)[] = [];
  if (options.state)
    conditions.push(`status ${options.state === "open" ? "" : "NOT"} IN ('PENDING','APPROVED')`);

  if (options.start !== undefined && options.end !== undefined) {
    conditions.push("pickup_at < ? AND ? < return_at");
    args.push(options.end, options.start);
  }
  const where = conditions.length ? ` WHERE ${conditions.join(" AND ")}` : "";
  const order =
    options.state === "past"
      ? "pickup_at DESC"
      : "CASE status WHEN 'PENDING' THEN 0 WHEN 'APPROVED' THEN 1 ELSE 2 END, pickup_at ASC";
  const sql = `SELECT id FROM reservations${where} ORDER BY ${order},id LIMIT ? OFFSET ?`;
  args.push(limit, offset);

  const ids = await rows<{ id: string }>(env.CLIENT, sql, args);
  return getReservations(
    env,
    ids.map(({ id }) => id),
    true
  );
}

export interface CreateReservationInput {
  pickupAt: number;
  returnAt: number;
  note?: string;
  items: Array<{ equipmentItemId: string; quantity: number }>;
}

function validateWindow(pickupAt: number, returnAt: number, allowStarted = false) {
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

export async function createReservation(
  env: Env,
  actor: CurrentUser,
  input: CreateReservationInput
) {
  validateWindow(input.pickupAt, input.returnAt);
  if (
    !input.items.length ||
    input.items.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1)
  ) {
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
    // Each request notifies the whole Board, so one person cannot send them without end.
    const sent = await one<{ waiting: number; today: number }>(
      tx,
      `SELECT COUNT(CASE WHEN status='PENDING' THEN 1 END) AS waiting,
              COUNT(CASE WHEN created_at>? THEN 1 END) AS today
         FROM reservations WHERE requested_by_user_id=?`,
      [Date.now() - 86_400_000, actor.id]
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
      const equipment = await one<{ id: string }>(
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
        createdAt,
      ],
    });
    for (const line of input.items) {
      await tx.execute({
        sql: "INSERT INTO reservation_lines(id,reservation_id,equipment_item_id,quantity) VALUES(?,?,?,?)",
        args: [id("line"), reservationId, line.equipmentItemId, line.quantity],
      });
    }
    await audit(tx, actor.id, "RESERVATION", reservationId, "RESERVATION_CREATED", {
      itemCount: input.items.length,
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

export async function refreshReturnNotificationsForUser(
  env: Env,
  userId: string,
  now = Date.now(),
  deadline = Infinity
) {
  // Most of the time nothing is due, and then nothing needs to be locked.
  const due = await one(
    env.CLIENT,
    `SELECT 1 FROM reservations r JOIN reservation_assets ra ON ra.reservation_id=r.id
      WHERE r.requested_by_user_id=? AND r.status='APPROVED' AND ra.state='BORROWED' AND r.return_at<=? LIMIT 1`,
    [userId, now + 60 * 60_000]
  );
  if (!due) return 0;
  return write(env, async (tx) => {
    const activeLoans = await rows<{ id: string; return_at: number; borrowed_count: number }>(
      tx,
      "SELECT r.id,r.return_at,COUNT(ra.id) AS borrowed_count " +
        "FROM reservations r " +
        "INNER JOIN reservation_assets ra ON ra.reservation_id=r.id " +
        "WHERE r.requested_by_user_id=? AND r.status='APPROVED' AND ra.state='BORROWED' " +
        "GROUP BY r.id,r.return_at",
      [userId]
    );
    const todayStart = tunisDayRange(now).start;
    let created = 0;

    for (const loan of activeLoans) {
      if (Date.now() >= deadline) break;
      const returnAt = Number(loan.return_at);
      const dueLabel = DateTime.fromMillis(returnAt, { zone: DISPLAY_TIME_ZONE }).toFormat(
        "ccc, d LLL 'at' HH:mm"
      );
      if (returnAt > now && returnAt <= now + 60 * 60_000) {
        const priorReminder = await one<{ id: string }>(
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
            "Your borrowed equipment is due back by " +
              dueLabel +
              ". Please return it to the Board.",
            loan.id
          );
          created++;
        }
      } else if (returnAt <= now) {
        const priorOverdue = await one<{ id: string }>(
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
            "The return time (" +
              dueLabel +
              ") has passed. Please return the borrowed equipment to the Board as soon as possible.",
            loan.id
          );
          created++;
        }
        const boardAlerted = await one<{ id: string }>(
          tx,
          "SELECT id FROM notifications WHERE reservation_id=? AND type='BOARD_RETURN_OVERDUE' AND message LIKE ? LIMIT 1",
          [loan.id, `%${dueLabel}%`]
        );
        if (!boardAlerted) {
          const borrower = await one<{ name: string; phone: string | null }>(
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

export async function refreshAllReturnNotifications(
  env: Env,
  now = Date.now(),
  deadline = Infinity
) {
  const borrowers = await rows<{ user_id: string }>(
    env.CLIENT,
    "SELECT DISTINCT r.requested_by_user_id AS user_id " +
      "FROM reservations r " +
      "INNER JOIN reservation_assets ra ON ra.reservation_id=r.id " +
      "WHERE r.status='APPROVED' AND ra.state='BORROWED' AND r.requested_by_user_id > COALESCE((SELECT value FROM maintenance_state WHERE key='reminder_cursor'),'') ORDER BY user_id LIMIT 100"
  );
  let created = 0;
  for (const borrower of borrowers) {
    if (Date.now() >= deadline) break;
    created += await refreshReturnNotificationsForUser(env, borrower.user_id, now, deadline);
    await env.CLIENT.execute({
      sql: "INSERT INTO maintenance_state(key,value) VALUES('reminder_cursor',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      args: [borrower.user_id],
    });
  }
  if (!borrowers.length)
    await env.CLIENT.execute("DELETE FROM maintenance_state WHERE key='reminder_cursor'");
  return { borrowersChecked: borrowers.length, notificationsCreated: created };
}

export async function approveReservation(
  env: Env,
  actor: CurrentUser,
  reservationId: string,
  _assignments?: Record<string, string[]>
) {
  await write(env, async (tx) => {
    const reservation = await one<{ status: string; pickup_at: number; return_at: number }>(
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
      args: [actor.id, timestamp, reservationId],
    });
    await audit(tx, actor.id, "RESERVATION", reservationId, "RESERVATION_APPROVED", {
      allocation: "QUANTITY_ONLY",
    });
    const requester = await one<{ requested_by_user_id: string }>(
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

export async function declineReservation(
  env: Env,
  actor: CurrentUser,
  reservationId: string,
  reason?: string
) {
  const cleanReason = reason?.trim() || null;
  await write(env, async (tx) => {
    const reservation = await one<{ status: string; requested_by_user_id: string }>(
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
      args: [Date.now(), reservationId],
    });
    await audit(tx, actor.id, "RESERVATION", reservationId, "RESERVATION_DECLINED", {
      reason: cleanReason,
    });
    await notify(
      tx,
      reservation.requested_by_user_id,
      "RESERVATION_DECLINED",
      "Reservation declined",
      "The Board declined your equipment reservation." +
        (cleanReason ? ` Reason: ${cleanReason}` : ""),
      reservationId
    );
  });
  return getReservation(env, reservationId, true);
}

export async function cancelReservation(
  env: Env,
  actor: CurrentUser,
  reservationId: string,
  isBoard = false
) {
  await write(env, async (tx) => {
    const reservation = await one<{
      status: string;
      pickup_at: number;
      requested_by_user_id: string;
    }>(tx, "SELECT status,pickup_at,requested_by_user_id FROM reservations WHERE id=?", [
      reservationId,
    ]);
    if (!reservation) throw new DomainError(404, "NOT_FOUND", "Reservation not found.");
    if (!isBoard && reservation.requested_by_user_id !== actor.id)
      throw new DomainError(404, "NOT_FOUND", "Reservation not found.");
    if (
      !["PENDING", "APPROVED"].includes(reservation.status) ||
      Number(reservation.pickup_at) <= Date.now()
    ) {
      throw new DomainError(
        409,
        "RESERVATION_CONFLICT",
        "This reservation can no longer be cancelled."
      );
    }
    const borrowed = await one<{ count: number }>(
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
      args: [Date.now(), reservationId],
    });
    await tx.execute({
      sql: "UPDATE assets SET state='AVAILABLE',updated_at=? WHERE id IN (SELECT asset_id FROM reservation_assets WHERE reservation_id=? AND state='RELEASED') AND state='RESERVED'",
      args: [Date.now(), reservationId],
    });
    await tx.execute({
      sql: "UPDATE reservations SET status='CANCELLED',updated_at=? WHERE id=?",
      args: [Date.now(), reservationId],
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

export async function forceDeleteReservation(env: Env, actor: CurrentUser, reservationId: string) {
  return await write(env, async (tx) => {
    const reservation = await one<{
      id: string;
      status: string;
      requested_by_user_id: string;
    }>(tx, "SELECT id,status,requested_by_user_id FROM reservations WHERE id=?", [reservationId]);
    if (!reservation) throw new DomainError(404, "NOT_FOUND", "Reservation not found.");

    const handover = await one<{ count: number }>(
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

    // Release any unused physical assets
    await tx.execute({
      sql: `UPDATE assets SET state='AVAILABLE', updated_at=?
            WHERE id IN (
              SELECT asset_id FROM reservation_assets
              WHERE reservation_id=? AND state='RESERVED'
            ) AND state='RESERVED'`,
      args: [Date.now(), reservationId],
    });

    // Delete reservation assets
    await tx.execute({
      sql: "DELETE FROM reservation_assets WHERE reservation_id=?",
      args: [reservationId],
    });

    // Delete reservation lines
    await tx.execute({
      sql: "DELETE FROM reservation_lines WHERE reservation_id=?",
      args: [reservationId],
    });

    // Nullify reservation_id in notifications
    await tx.execute({
      sql: "UPDATE notifications SET reservation_id=NULL WHERE reservation_id=?",
      args: [reservationId],
    });

    // Delete the reservation itself
    await tx.execute({
      sql: "DELETE FROM reservations WHERE id=?",
      args: [reservationId],
    });

    // Audit log
    await audit(tx, actor.id, "RESERVATION", reservationId, "RESERVATION_FORCE_DELETED", {
      previousStatus: reservation.status,
    });

    // Notify requester if not the actor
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

async function assignApprovedReservation(
  tx: WriteTransaction,
  actor: CurrentUser,
  reservationId: string,
  pickupAt: number,
  returnAt: number,
  _assignments?: Record<string, string[]>
) {
  await checkQuantities(tx, reservationId, pickupAt, returnAt);
  await audit(tx, actor.id, "RESERVATION", reservationId, "RESERVATION_RESCHEDULED", {
    pickupAt,
    returnAt,
    allocation: "QUANTITY_ONLY",
  });
}

export async function rescheduleReservation(
  env: Env,
  actor: CurrentUser,
  reservationId: string,
  pickupAt: number,
  returnAt: number,
  assignments?: Record<string, string[]>
) {
  validateWindow(pickupAt, returnAt);
  await write(env, async (tx) => {
    const reservation = await one<{ status: string; pickup_at: number }>(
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
    const pickedUp = await one<{ count: number }>(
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
    const borrowed = await one<{ count: number }>(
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
      args: [reservationId],
    });
    await tx.execute({
      sql: "UPDATE reservation_assets SET state='RELEASED',updated_at=? WHERE reservation_id=? AND state='RESERVED'",
      args: [Date.now(), reservationId],
    });
    await tx.execute({
      sql: "UPDATE assets SET state='AVAILABLE',updated_at=? WHERE id IN (SELECT asset_id FROM reservation_assets WHERE reservation_id=? AND state='RELEASED') AND state='RESERVED'",
      args: [Date.now(), reservationId],
    });
    await tx.execute({
      sql: "UPDATE reservations SET pickup_at=?,return_at=?,updated_at=? WHERE id=?",
      args: [pickupAt, returnAt, Date.now(), reservationId],
    });
    await assignApprovedReservation(tx, actor, reservationId, pickupAt, returnAt, assignments);
    const requester = await one<{ requested_by_user_id: string }>(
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

export type ScanResult =
  | {
      operation: "CHECKED_OUT" | "RETURNED";
      assetName: string;
      assetCode: string;
      reservationId?: string;
      borrowerName?: string;
      returnAt?: string;
    }
  | {
      code: "RESERVATION_SELECTION_REQUIRED";
      assetName: string;
      assetCode: string;
      reservations: Array<{
        id: string;
        borrowerName: string;
        chapterName?: string | null;
        pickupAt: string;
        returnAt: string;
        quantity: number;
        uncollectedCount: number;
      }>;
    };

async function collectMaterial(
  tx: WriteTransaction,
  actor: CurrentUser,
  reservationId: string,
  assetId: string,
  timestamp: number
) {
  const reservation = await one<{
    status: string;
    pickup_at: number;
    return_at: number;
    requested_by_user_id: string;
    borrower_name: string;
  }>(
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
  const priorPickup = await one<{ count: number }>(
    tx,
    "SELECT COUNT(*) AS count FROM reservation_assets WHERE reservation_id=? AND actual_pickup_at IS NOT NULL",
    [reservationId]
  );
  if (!Number(priorPickup?.count) && timestamp >= Number(reservation.pickup_at) + PICKUP_GRACE_MS)
    throw new DomainError(409, "PICKUP_EXPIRED", "The first pickup deadline has expired.");
  const asset = await one<{
    equipment_item_id: string;
    state: string;
    active: number;
    equipment_active: number;
  }>(
    tx,
    "SELECT a.equipment_item_id,a.state,a.active,e.active AS equipment_active FROM assets a JOIN equipment_items e ON e.id=a.equipment_item_id WHERE a.id=?",
    [assetId]
  );
  if (!asset || !asset.active || !["AVAILABLE", "RESERVED"].includes(asset.state))
    throw new DomainError(409, "ASSET_UNAVAILABLE", "This material is not available for pickup.");
  const existing = await one<{ id: string }>(
    tx,
    "SELECT id FROM reservation_assets WHERE asset_id=? AND (state='BORROWED' OR (reservation_id=? AND actual_pickup_at IS NOT NULL))",
    [assetId, reservationId]
  );
  if (existing)
    throw new DomainError(409, "INVALID_CHECKOUT", "This material has already been collected.");
  const line = await one<{ id: string; quantity: number; collected: number }>(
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
      timestamp,
    ],
  });
  await tx.execute({
    sql: "UPDATE assets SET state='BORROWED',last_scan_at=?,updated_at=? WHERE id=?",
    args: [timestamp, timestamp, assetId],
  });
  await audit(tx, actor.id, "ASSET", assetId, "ASSET_CHECKED_OUT", { reservationId });
  return reservation;
}

export async function handoverReservation(
  env: Env,
  actor: CurrentUser,
  reservationId: string,
  assetIds: string[] = []
) {
  if (!assetIds.length || new Set(assetIds).size !== assetIds.length)
    throw new DomainError(400, "VALIDATION", "Select the material labels actually handed over.");
  return write(env, async (tx) => {
    const timestamp = Date.now();
    for (const assetId of assetIds)
      await collectMaterial(tx, actor, reservationId, assetId, timestamp);
    const reservation = await one<{ requested_by_user_id: string }>(
      tx,
      "SELECT requested_by_user_id FROM reservations WHERE id=?",
      [reservationId]
    );
    await notify(
      tx,
      reservation!.requested_by_user_id,
      "ASSET_CHECKED_OUT",
      "Equipment handed over",
      "Equipment collection has been recorded. Please return it by the reservation deadline.",
      reservationId
    );
    return { ok: true, handedOverCount: assetIds.length };
  });
}

/** Records a whole handover from one reservation QR scan, by quantity rather than by label. */
export async function recordHandover(
  env: Env,
  actor: CurrentUser,
  reservationId: string,
  operation: "GIVE" | "RETURN",
  quantities?: Record<string, number>,
  damage?: DamageInput
) {
  if (damage && operation !== "RETURN")
    throw new DomainError(400, "VALIDATION", "Damage is recorded when equipment comes back.");
  await write(env, async (tx) => {
    const reservation = await one<{
      requested_by_user_id: string;
      requester_name: string;
      return_at: number;
    }>(
      tx,
      "SELECT r.requested_by_user_id,u.name AS requester_name,r.return_at FROM reservations r JOIN user u ON u.id=r.requested_by_user_id WHERE r.id=?",
      [reservationId]
    );
    if (!reservation) throw new DomainError(404, "NOT_FOUND", "Reservation not found.");
    const lines = await rows<{
      id: string;
      equipment_item_id: string;
      name: string;
      quantity: number;
      collected: number;
      borrowed: number;
    }>(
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
    const done: string[] = [];
    const left: string[] = [];
    const damagedUnits: DamagedUnit[] = [];
    for (const line of lines) {
      const outstanding =
        operation === "GIVE"
          ? Number(line.quantity) - Number(line.collected)
          : Number(line.borrowed);
      const count = quantities ? (quantities[line.id] ?? 0) : outstanding;
      if (count > outstanding)
        throw new DomainError(
          409,
          "QUANTITY_REACHED",
          `Only ${outstanding} × ${line.name} can be recorded. Refresh and try again.`
        );
      if (count < outstanding) left.push(`${outstanding - count} × ${line.name}`);
      if (!count) continue;
      done.push(`${count} × ${line.name}`);

      if (operation === "GIVE") {
        const units = await rows<{ id: string }>(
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
            `Only ${units.length} × ${line.name} are in stock right now. Others may not have been returned yet.`
          );
        for (const unit of units)
          await collectMaterial(tx, actor, reservationId, unit.id, timestamp);
      } else {
        const out = await rows<{ id: string; asset_id: string; asset_code: string }>(
          tx,
          "SELECT ra.id,ra.asset_id,a.asset_code FROM reservation_assets ra JOIN assets a ON a.id=ra.asset_id WHERE ra.reservation_line_id=? AND ra.state='BORROWED' ORDER BY ra.id",
          [line.id]
        );
        const isDamaged = (unit: { asset_id: string }) =>
          Boolean(damage?.assetIds.includes(unit.asset_id));
        // Damaged units are named, so they are always among the ones coming back.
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
              name: line.name,
            });
          await tx.execute({
            sql: "UPDATE reservation_assets SET state='RETURNED',actual_return_at=?,checked_in_by_user_id=?,updated_at=? WHERE id=? AND state='BORROWED'",
            args: [timestamp, actor.id, timestamp, unit.id],
          });
          await tx.execute({
            sql: "UPDATE assets SET state=?,last_scan_at=?,updated_at=? WHERE id=? AND state='BORROWED'",
            args: [
              isDamaged(unit) ? "OUT_OF_SERVICE" : "AVAILABLE",
              timestamp,
              timestamp,
              unit.asset_id,
            ],
          });
          await audit(tx, actor.id, "ASSET", unit.asset_id, "ASSET_RETURNED", {
            reservationId,
            ...(isDamaged(unit) ? { damaged: true } : {}),
          });
        }
      }
    }
    if (!done.length)
      throw new DomainError(
        409,
        "NOTHING_TO_RECORD",
        operation === "GIVE"
          ? "There is nothing left to give for this reservation."
          : "There is nothing to return for this reservation."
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
      operation === "GIVE"
        ? `You received ${done.join(", ")}. Please return by ${shortTime(Number(reservation.return_at))}.`
        : `The Board received ${done.join(", ")}.` +
            (left.length
              ? ` Still to return: ${left.join(", ")}.`
              : " Everything is back, thank you.") +
            (damage
              ? ` Damage noted on ${damagedUnits.map((unit) => unit.name).join(", ")}: ${damage.note}`
              : ""),
      reservationId
    );
  });
  return getReservation(env, reservationId, true);
}

export async function scanAsset(
  env: Env,
  actor: CurrentUser,
  qrToken: string,
  idempotencyKey: string,
  reservationId?: string,
  operation?: "CHECKED_OUT" | "RETURNED"
): Promise<ScanResult> {
  if (!/^[a-f0-9]{64}$/i.test(qrToken))
    throw new DomainError(400, "INVALID_ASSET", "This QR code is not valid.");
  if (!/^[a-zA-Z0-9_-]{12,120}$/.test(idempotencyKey))
    throw new DomainError(400, "VALIDATION", "A valid scan operation key is required.");
  return write(env, async (tx) => {
    const replay = await one<{ response: string }>(
      tx,
      "SELECT response FROM idempotency_keys WHERE actor_id=? AND operation='ASSET_SCAN' AND key=?",
      [actor.id, idempotencyKey]
    );
    if (replay) return JSON.parse(replay.response) as ScanResult;

    const asset = await one<{
      id: string;
      asset_code: string;
      state: string;
      active: number;
      last_scan_at: number | null;
      equipment_name: string;
      equipment_item_id: string;
    }>(
      tx,
      "SELECT a.id,a.asset_code,a.state,a.active,a.last_scan_at,a.equipment_item_id,e.name AS equipment_name FROM assets a INNER JOIN equipment_items e ON e.id=a.equipment_item_id WHERE a.qr_token=?",
      [qrToken]
    );
    if (!asset) throw new DomainError(404, "INVALID_ASSET", "No equipment matches this QR code.");
    if (reservationId && operation === "RETURNED") {
      const assignment = await one<{ id: string }>(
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
    if (
      asset.last_scan_at !== null &&
      timestamp - Number(asset.last_scan_at) < DUPLICATE_SCAN_WINDOW_MS
    ) {
      throw new DomainError(
        409,
        "DUPLICATE_SCAN",
        "This QR was just processed. Wait a moment before scanning it again."
      );
    }

    let result: ScanResult;
    if (asset.state === "BORROWED") {
      const assignment = await one<{
        id: string;
        reservation_id: string;
        return_at: number;
        requested_by_user_id: string;
        borrower_name: string;
      }>(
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
        args: [timestamp, actor.id, timestamp, assignment.id],
      });
      await tx.execute({
        sql: "UPDATE assets SET state='AVAILABLE',last_scan_at=?,updated_at=? WHERE id=?",
        args: [timestamp, timestamp, asset.id],
      });
      await finalizeReservationIfFinished(tx, assignment.reservation_id, timestamp);
      await audit(tx, actor.id, "ASSET", asset.id, "ASSET_RETURNED", {
        reservationId: assignment.reservation_id,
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
        reservationId: assignment.reservation_id,
      };
    } else {
      if (operation === "RETURNED") {
        throw new DomainError(409, "ALREADY_RETURNED", "This asset has no active checkout.");
      }
      let targetReservationId = reservationId;
      if (!targetReservationId) {
        const eligible = await rows<{
          id: string;
          pickup_at: number;
          return_at: number;
          quantity: number;
          collected: number;
          borrower_name: string;
          chapter_name: string | null;
        }>(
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
              uncollectedCount: Number(r.quantity) - Number(r.collected),
            })),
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
        returnAt: new Date(Number(activeAssignment.return_at)).toISOString(),
      };
    }

    await tx.execute({
      sql: "INSERT INTO idempotency_keys(actor_id,operation,key,response,created_at) VALUES(?,'ASSET_SCAN',?,?,?)",
      args: [actor.id, idempotencyKey, JSON.stringify(result), timestamp],
    });
    return result;
  });
}

export function tunisDayRange(timestamp = Date.now()) {
  const localStart = DateTime.fromMillis(timestamp, { zone: DISPLAY_TIME_ZONE }).startOf("day");
  return {
    start: localStart.toUTC().toMillis(),
    end: localStart.plus({ days: 1 }).toUTC().toMillis(),
  };
}

export async function boardDashboard(env: Env) {
  const now = Date.now();
  const { start, end } = tunisDayRange(now);
  const [pickups, returns, borrowed, overdue, nextPickups, nextReturns] = await Promise.all([
    one<{ count: number }>(
      env.CLIENT,
      "SELECT COUNT(DISTINCT r.id) AS count FROM reservations r WHERE r.status='APPROVED' AND r.pickup_at>=? AND r.pickup_at<?",
      [start, end]
    ),
    one<{ count: number }>(
      env.CLIENT,
      "SELECT COUNT(DISTINCT r.id) AS count FROM reservations r JOIN reservation_assets ra ON ra.reservation_id=r.id WHERE ra.state='BORROWED' AND r.return_at>=? AND r.return_at<?",
      [start, end]
    ),
    one<{ count: number }>(
      env.CLIENT,
      "SELECT COUNT(*) AS count FROM assets WHERE state='BORROWED' AND active=1"
    ),
    one<{ count: number }>(
      env.CLIENT,
      "SELECT COUNT(DISTINCT ra.asset_id) AS count FROM reservation_assets ra JOIN reservations r ON r.id=ra.reservation_id WHERE ra.state='BORROWED' AND r.return_at<?",
      [now]
    ),
    rows<{ id: string }>(
      env.CLIENT,
      "SELECT id FROM reservations WHERE status='APPROVED' AND pickup_at>=? ORDER BY pickup_at LIMIT 5",
      [now]
    ),
    rows<{ id: string }>(
      env.CLIENT,
      "SELECT DISTINCT r.id FROM reservations r JOIN reservation_assets ra ON ra.reservation_id=r.id WHERE ra.state='BORROWED' AND r.return_at>=? ORDER BY r.return_at LIMIT 5",
      [now]
    ),
  ]);
  return {
    pickupsToday: Number(pickups?.count ?? 0),
    returnsToday: Number(returns?.count ?? 0),
    currentlyBorrowed: Number(borrowed?.count ?? 0),
    overdue: Number(overdue?.count ?? 0),
    nextPickups: await getReservations(
      env,
      nextPickups.map(({ id }) => id),
      true
    ),
    nextReturns: await getReservations(
      env,
      nextReturns.map(({ id }) => id),
      true
    ),
  };
}

export async function calendarEvents(
  env: Env,
  start: number,
  end: number,
  filters: { equipmentItemId?: string; borrower?: string; status?: string } = {}
) {
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start >= end ||
    end - start > 93 * 86_400_000
  ) {
    throw new DomainError(400, "INVALID_TIME_RANGE", "Choose a calendar range under 93 days.");
  }
  const ids = await rows<{ id: string }>(
    env.CLIENT,
    `SELECT DISTINCT r.id FROM reservations r
       LEFT JOIN reservation_assets ra ON ra.reservation_id=r.id
      WHERE ((r.status IN ('APPROVED', 'COMPLETED') AND r.pickup_at < ? AND ? < r.return_at) OR ra.state='BORROWED')
      ORDER BY r.pickup_at`,
    [end, start]
  );
  const reservations = await getReservations(
    env,
    ids.map(({ id }) => id),
    true
  );
  return reservations
    .filter((reservation): reservation is ReservationDTO => Boolean(reservation))
    .flatMap((reservation) =>
      reservation.items
        .filter(
          (item) => !filters.equipmentItemId || item.equipmentItemId === filters.equipmentItemId
        )
        .filter(() => !filters.borrower || reservation.borrower.id === filters.borrower)
        .filter(
          () =>
            !filters.status ||
            reservation.derivedStatus === filters.status ||
            reservation.status === filters.status
        )
        .map((item) => ({
          id: `${reservation.id}:${item.lineId}`,
          reservationId: reservation.id,
          lineId: item.lineId,
          assetId: item.lineId,
          title: `${item.quantity}× ${item.name} · ${reservation.borrower.name}`,
          equipmentName: item.name,
          assetCode: `${item.quantity} units`,
          quantity: item.quantity,
          borrowerName: reservation.borrower.name,
          requesterName: reservation.requestedBy.name,
          start: reservation.pickupAt,
          end: reservation.returnAt,
          status: reservation.derivedStatus,
        }))
    );
}

export async function listBoardAudit(env: Env, options: { offset?: number; limit?: number } = {}) {
  const { offset, limit } = pagination(options.offset, options.limit);
  return rows<Record<string, unknown>>(
    env.CLIENT,
    `SELECT a.id,a.entity_type AS entityType,a.entity_id AS entityId,a.action,a.created_at AS createdAt,
            a.data,CASE WHEN a.actor_type='SYSTEM' THEN 'System · ' || a.actor_id ELSE u.name END AS actorName
       FROM audit_events a LEFT JOIN user u ON u.id=a.actor_user_id
      ORDER BY a.created_at DESC,a.id LIMIT ? OFFSET ?`,
    [limit, offset]
  );
}

export function createQrToken() {
  return opaqueToken();
}

export function randomId(prefix: string) {
  return id(prefix);
}

export { deliverNotificationEmails } from "./notification-delivery";
import { deliverNotificationEmails } from "./notification-delivery";

export async function runReservationMaintenance(env: Env, now = Date.now()) {
  const deadline = Date.now() + 20_000;
  const expiredReservations = await expireUncollectedReservations(env, now, deadline);
  if (Date.now() < deadline) await reconcileExpiredReservations(env, now, deadline);
  const reminders =
    Date.now() < deadline
      ? await refreshAllReturnNotifications(env, now, deadline)
      : { notificationsCreated: 0 };
  // Pushes are quick and sent together, so they never hold back the emails for long.
  const pushResults =
    Date.now() < deadline ? await deliverPushNotifications(env, now) : { sent: 0 };
  const emailResults =
    Date.now() < deadline ? await deliverNotificationEmails(env, now, deadline) : { sent: 0 };
  if (Date.now() < deadline)
    await write(env, async (tx) => {
      await tx.execute({
        sql: "DELETE FROM rate_limit_buckets WHERE key_hash IN (SELECT key_hash FROM rate_limit_buckets WHERE window_start<? LIMIT 500)",
        args: [now - 24 * 60 * 60_000],
      });
      await tx.execute({ sql: "DELETE FROM session WHERE expiresAt<?", args: [now] });
      await tx.execute({ sql: "DELETE FROM verification WHERE expiresAt<?", args: [now] });
      await tx.execute({
        sql: "DELETE FROM idempotency_keys WHERE rowid IN (SELECT rowid FROM idempotency_keys WHERE created_at<? LIMIT 500)",
        args: [now - 7 * 24 * 60 * 60_000],
      });
      await tx.execute({
        sql: "DELETE FROM notifications WHERE id IN (SELECT n.id FROM notifications n LEFT JOIN notification_emails ne ON ne.notification_id=n.id WHERE n.created_at<? AND (ne.status IS NULL OR ne.status IN ('SENT','SKIPPED')) LIMIT 500)",
        args: [now - 90 * 24 * 60 * 60_000],
      });
    });
  return {
    expiredReservations,
    remindersCreated: reminders.notificationsCreated,
    emailsSent: emailResults.sent,
    pushesSent: pushResults.sent,
  };
}
