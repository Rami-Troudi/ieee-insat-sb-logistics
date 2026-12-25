import type { DamageDTO } from "../shared/contracts";
import type { CurrentUser, Env } from "./env";
import { capacityAndDemand, notifyBoard, one, randomId, rows, type SqlExecutor } from "./domain";
import { DomainError } from "./security";

const MAX_PHOTO_BYTES = 500 * 1024;
/** Base64 is a third larger than the bytes it carries. */
export const MAX_PHOTO_TEXT = Math.ceil(MAX_PHOTO_BYTES / 3) * 4;

export interface DamageInput {
  assetIds: string[];
  note: string;
  /** A JPEG as base64, already reduced by the phone. */
  photo?: string;
}

export interface DamagedUnit {
  assetId: string;
  assetCode: string;
  equipmentItemId: string;
  name: string;
}

function decodePhoto(text: string) {
  const bytes = Buffer.from(text, "base64");
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!jpeg || bytes.length > MAX_PHOTO_BYTES)
    throw new DomainError(400, "INVALID_PHOTO", "This photo cannot be used. Take another one.");
  return new Uint8Array(bytes);
}

/** Stores one report per unit. The caller has already taken the units out of service. */
export async function reportDamage(
  tx: SqlExecutor,
  actor: CurrentUser,
  reservationId: string,
  borrowerName: string,
  units: DamagedUnit[],
  damage: DamageInput,
  now: number
) {
  let photoId: string | null = null;
  if (damage.photo) {
    photoId = randomId("photo");
    await tx.execute({
      sql: "INSERT INTO damage_photos(id,data,created_at) VALUES(?,?,?)",
      args: [photoId, decodePhoto(damage.photo), now],
    });
  }
  for (const unit of units)
    await tx.execute({
      sql: "INSERT INTO damage_reports(id,asset_id,reservation_id,reported_by_user_id,note,photo_id,created_at) VALUES(?,?,?,?,?,?,?)",
      args: [randomId("damage"), unit.assetId, reservationId, actor.id, damage.note, photoId, now],
    });

  const short: string[] = [];
  for (const [equipmentItemId, name] of new Map(units.map((u) => [u.equipmentItemId, u.name]))) {
    const { capacity, demand } = await capacityAndDemand(tx, equipmentItemId);
    if (capacity < demand) short.push(name);
  }
  await notifyBoard(
    tx,
    "DAMAGE_REPORTED",
    "Equipment returned damaged",
    `${units.map((unit) => `${unit.name} ${unit.assetCode}`).join(", ")} came back damaged from ${borrowerName}: ${damage.note}` +
      (short.length
        ? ` Approved reservations may now be missing ${short.join(", ")}. Please check the calendar.`
        : ""),
    reservationId
  );
}

/** Putting a unit back in stock, or retiring it, closes its report. */
export function resolveDamage(tx: SqlExecutor, assetId: string, actorId: string) {
  return tx.execute({
    sql: "UPDATE damage_reports SET resolved_at=?,resolved_by_user_id=? WHERE asset_id=? AND resolved_at IS NULL",
    args: [Date.now(), actorId, assetId],
  });
}

export async function openDamage(env: Env) {
  const reports = await rows<{
    id: string;
    asset_id: string;
    note: string;
    photo_id: string | null;
    created_at: number;
    borrower_name: string;
  }>(
    env.CLIENT,
    `SELECT d.id,d.asset_id,d.note,d.photo_id,d.created_at,u.name AS borrower_name
       FROM damage_reports d JOIN reservations r ON r.id=d.reservation_id
       JOIN user u ON u.id=r.requested_by_user_id
      WHERE d.resolved_at IS NULL ORDER BY d.created_at`
  );
  return new Map<string, DamageDTO>(
    reports.map((report) => [
      report.asset_id,
      {
        id: report.id,
        note: report.note,
        hasPhoto: Boolean(report.photo_id),
        reportedAt: new Date(Number(report.created_at)).toISOString(),
        borrowerName: report.borrower_name,
      },
    ])
  );
}

export async function damagePhoto(env: Env, reportId: string) {
  const photo = await one<{ data: ArrayBuffer }>(
    env.CLIENT,
    "SELECT p.data FROM damage_reports d JOIN damage_photos p ON p.id=d.photo_id WHERE d.id=?",
    [reportId]
  );
  if (!photo) throw new DomainError(404, "NOT_FOUND", "Photo not found.");
  return photo.data;
}
