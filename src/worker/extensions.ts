import type { ExtensionDTO } from "../shared/contracts";
import type { CurrentUser, Env } from "./env";
import {
  audit,
  describeLines,
  getReservation,
  notify,
  notifyBoard,
  one,
  randomId,
  rows,
  shortTime,
  write,
  type SqlExecutor,
} from "./domain";
import { DomainError } from "./security";
import { availableQuantity } from "./stock";

/** The loan as an extension needs it: approved, with something still in the borrower's hands. */
async function currentLoan(tx: SqlExecutor, reservationId: string) {
  const loan = await one<{
    status: string;
    return_at: number;
    requested_by_user_id: string;
    borrowed: number;
  }>(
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
    active: loan.status === "APPROVED" && Number(loan.borrowed) > 0,
  };
}

/** Everything not yet returned must stay free of other bookings until the new time. */
async function assertFreeUntil(
  tx: SqlExecutor,
  reservationId: string,
  returnAt: number,
  newReturnAt: number
) {
  const lines = await rows<{ equipment_item_id: string; name: string; kept: number }>(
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

export async function requestExtension(
  env: Env,
  actor: CurrentUser,
  reservationId: string,
  newReturnAt: number
) {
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
      args: [randomId("extension"), reservationId, loan.returnAt, newReturnAt, Date.now()],
    });
    await audit(tx, actor.id, "RESERVATION", reservationId, "EXTENSION_REQUESTED", {
      returnAt: newReturnAt,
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

export async function answerExtension(
  env: Env,
  actor: CurrentUser,
  reservationId: string,
  approve: boolean,
  reason?: string
) {
  await write(env, async (tx) => {
    const loan = await currentLoan(tx, reservationId);
    const request = await one<{ id: string; requested_return_at: number }>(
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
        args: [newReturnAt, now, reservationId],
      });
    }
    await tx.execute({
      sql: "UPDATE extension_requests SET status=?,reason=?,answered_by_user_id=?,answered_at=? WHERE id=?",
      args: [approve ? "APPROVED" : "DECLINED", cleanReason, actor.id, now, request.id],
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
      approve
        ? `Your new return time is ${shortTime(newReturnAt)}.`
        : `Please still return the equipment by ${shortTime(loan.returnAt)}.` +
            (cleanReason ? ` Reason: ${cleanReason}` : ""),
      reservationId
    );
  });
  return getReservation(env, reservationId, true);
}

/** Once nothing is out any more, an unanswered request has no purpose. */
export function closeExtension(tx: SqlExecutor, reservationId: string, now: number) {
  return tx.execute({
    sql: "UPDATE extension_requests SET status='CLOSED',answered_at=? WHERE reservation_id=? AND status='PENDING'",
    args: [now, reservationId],
  });
}

/** The latest request of each reservation, unless it was closed by the return. */
export async function latestExtensions(tx: SqlExecutor, reservationIds: string[]) {
  const found = await rows<{
    reservation_id: string;
    status: ExtensionDTO["status"] | "CLOSED";
    requested_return_at: number;
    reason: string | null;
  }>(
    tx,
    `SELECT reservation_id,status,requested_return_at,reason FROM extension_requests
      WHERE reservation_id IN (${reservationIds.map(() => "?").join(",")}) ORDER BY created_at,rowid`,
    reservationIds
  );
  const latest = new Map<string, ExtensionDTO>();
  for (const row of found)
    if (row.status === "CLOSED") latest.delete(row.reservation_id);
    else
      latest.set(row.reservation_id, {
        status: row.status,
        returnAt: new Date(Number(row.requested_return_at)).toISOString(),
        reason: row.reason,
      });
  return latest;
}
