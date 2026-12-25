import type { Client } from "@libsql/client";
import { rows, type SqlExecutor } from "./domain";
import type { Env } from "./env";

type Loan = {
  reservationId: string;
  pickupAt: number;
  returnAt: number;
  quantity: number;
  returned: number;
  borrowed: number;
};
/** Usable units of each item, and every approved or running loan of it. */
export type Stock = Map<string, { units: number; loans: Loan[] }>;

const DAY = 86_400_000;
/**
 * When a borrowed unit can be promised again. A late unit has no known return, so it stays
 * blocked for as long as it has already been late, and for a day at least.
 */
export function unitsHeldUntil(returnAt: number, now = Date.now()) {
  return returnAt > now ? returnAt : now + Math.max(DAY, now - returnAt);
}

/** Two queries, however many items there are. Give one item's id to read only that one. */
export async function loadStock(tx: SqlExecutor, equipmentId?: string): Promise<Stock> {
  const args = equipmentId === undefined ? [] : [equipmentId];
  const [units, loans] = await Promise.all([
    rows<{ id: string; units: number }>(
      tx,
      `SELECT e.id,COUNT(a.id) AS units FROM equipment_items e
         LEFT JOIN assets a ON a.equipment_item_id=e.id AND a.active=1
          AND a.state NOT IN ('OUT_OF_SERVICE','RETIRED')
        WHERE e.active=1 ${args.length ? "AND e.id=?" : ""} GROUP BY e.id`,
      args
    ),
    rows<Record<string, number | string>>(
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
    ),
  ]);
  const stock: Stock = new Map(
    units.map((row) => [row.id, { units: Number(row.units), loans: [] }])
  );
  for (const loan of loans)
    stock.get(String(loan.equipment_item_id))?.loans.push({
      reservationId: String(loan.id),
      pickupAt: Number(loan.pickup_at),
      returnAt: Number(loan.return_at),
      quantity: Number(loan.quantity),
      returned: Number(loan.returned),
      borrowed: Number(loan.borrowed),
    });
  return stock;
}

/** Units of an item that stay free during the whole window. */
export function freeUnits(
  stock: Stock,
  equipmentId: string,
  pickupAt: number,
  returnAt: number,
  excludeReservationId = ""
) {
  const item = stock.get(equipmentId);
  if (!item) return 0;
  const events: Array<{ time: number; delta: number }> = [];
  for (const loan of item.loans) {
    if (loan.reservationId === excludeReservationId || loan.pickupAt >= returnAt) continue;
    for (const { held, until } of [
      { held: loan.borrowed, until: unitsHeldUntil(loan.returnAt) },
      { held: loan.quantity - loan.returned - loan.borrowed, until: loan.returnAt },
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

/** For decisions: always read inside the transaction that acts on the answer. */
export const availableQuantity = async (
  tx: SqlExecutor,
  equipmentId: string,
  pickupAt: number,
  returnAt: number,
  excludeReservationId = ""
) =>
  freeUnits(
    await loadStock(tx, equipmentId),
    equipmentId,
    pickupAt,
    returnAt,
    excludeReservationId
  );

const remembered = new WeakMap<Client, { since: number; stock: Promise<Stock> }>();

/**
 * For showing: the catalogue, the kits and the + button. Everyone looking at the same moment shares
 * one reading, whatever dates they chose. A change made here is visible at once, and one made by
 * another server within a few seconds. Sending a request always checks the real stock.
 */
export function currentStock(env: Env): Promise<Stock> {
  if (!env.STOCK_CACHE_MS) return loadStock(env.CLIENT);
  const known = remembered.get(env.CLIENT);
  if (known && Date.now() - known.since < env.STOCK_CACHE_MS) return known.stock;
  const stock = loadStock(env.CLIENT);
  remembered.set(env.CLIENT, { since: Date.now(), stock });
  // A failed reading must not be repeated to everyone.
  stock.catch(() => forgetStock(env));
  return stock;
}

export const forgetStock = (env: Env) => remembered.delete(env.CLIENT);
