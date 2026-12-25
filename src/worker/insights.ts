import type { BorrowerHistory, StatisticsDTO } from "../shared/contracts";
import type { Env } from "./env";
import { one, rows, type SqlExecutor } from "./domain";

const DAY = 86_400_000;
/** The same half hour of tolerance the pickup has. */
const LATE_TOLERANCE = 30 * 60_000;

/** Past loans of the people responsible for them. Only ever sent to the Board. */
export async function borrowerHistories(tx: SqlExecutor, userIds: string[], now = Date.now()) {
  const ids = [...new Set(userIds)];
  if (!ids.length) return new Map<string, BorrowerHistory>();
  const found = await rows<{ user_id: string; loans: number; late: number; damaged: number }>(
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
  return new Map<string, BorrowerHistory>(
    found.map((row) => [
      row.user_id,
      { loans: Number(row.loans), late: Number(row.late), damaged: Number(row.damaged) },
    ])
  );
}

/** Share of the period during which every usable unit was out. */
function shareWithNothingLeft(
  loans: Array<{ from: number; to: number }>,
  units: number,
  start: number,
  end: number
) {
  if (!units) return 0;
  const events = loans
    .map((loan) => ({ from: Math.max(loan.from, start), to: Math.min(loan.to, end) }))
    .filter((loan) => loan.from < loan.to)
    .flatMap((loan) => [
      { time: loan.from, delta: 1 },
      { time: loan.to, delta: -1 },
    ])
    .sort((a, b) => a.time - b.time || a.delta - b.delta);
  let out = 0;
  let empty = 0;
  events.forEach((event, index) => {
    out += event.delta;
    if (out >= units) empty += (events[index + 1]?.time ?? event.time) - event.time;
  });
  return empty / (end - start);
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null;
};

export async function statistics(env: Env, days: number, now = Date.now()): Promise<StatisticsDTO> {
  const start = now - days * DAY;
  const [requests, loans, damaged, answers, equipment, units] = await Promise.all([
    one<{ total: number; declined: number }>(
      env.CLIENT,
      "SELECT COUNT(*) AS total,COUNT(CASE WHEN status='DECLINED' THEN 1 END) AS declined FROM reservations WHERE created_at>=?",
      [start]
    ),
    one<{ total: number; late: number }>(
      env.CLIENT,
      `SELECT COUNT(DISTINCT r.id) AS total,
              COUNT(DISTINCT CASE WHEN COALESCE(ra.actual_return_at,?)>r.return_at+${LATE_TOLERANCE} THEN r.id END) AS late
         FROM reservations r JOIN reservation_assets ra ON ra.reservation_id=r.id WHERE ra.actual_pickup_at>=?`,
      [now, start]
    ),
    one<{ total: number }>(
      env.CLIENT,
      "SELECT COUNT(*) AS total FROM damage_reports WHERE created_at>=?",
      [start]
    ),
    rows<{ waited: number }>(
      env.CLIENT,
      `SELECT MIN(a.created_at)-r.created_at AS waited FROM reservations r
         JOIN audit_events a ON a.entity_type='RESERVATION' AND a.entity_id=r.id
          AND a.action IN ('RESERVATION_APPROVED','RESERVATION_DECLINED')
        WHERE r.created_at>=? GROUP BY r.id`,
      [start]
    ),
    rows<{ id: string; name: string; units: number }>(
      env.CLIENT,
      `SELECT e.id,e.name,(SELECT COUNT(*) FROM assets a WHERE a.equipment_item_id=e.id AND a.active=1
                AND a.state NOT IN ('OUT_OF_SERVICE','RETIRED')) AS units
         FROM equipment_items e WHERE e.active=1`
    ),
    rows<{ equipment_item_id: string; reservation_id: string; picked: number; back: number }>(
      env.CLIENT,
      `SELECT a.equipment_item_id,ra.reservation_id,ra.actual_pickup_at AS picked,COALESCE(ra.actual_return_at,?) AS back
         FROM reservation_assets ra JOIN assets a ON a.id=ra.asset_id
        WHERE ra.actual_pickup_at IS NOT NULL AND COALESCE(ra.actual_return_at,?)>?`,
      [now, now, start]
    ),
  ]);
  const waited = median(answers.map((answer) => Number(answer.waited)));
  return {
    days,
    requests: Number(requests?.total ?? 0),
    declined: Number(requests?.declined ?? 0),
    loans: Number(loans?.total ?? 0),
    lateLoans: Number(loans?.late ?? 0),
    damaged: Number(damaged?.total ?? 0),
    answerMinutes: waited === null ? null : Math.round(waited / 60_000),
    equipment: equipment
      .map((item) => {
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
          ),
        };
      })
      .sort((a, b) => b.loans - a.loans || a.name.localeCompare(b.name)),
  };
}
