import { Hono } from "hono";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { pagination } from "../../shared/contracts";
import { MAX_PHOTO_TEXT } from "../damage";
import { schema } from "../database";
import {
  approveReservation,
  boardDashboard,
  calendarEvents,
  cancelReservation,
  declineReservation,
  findAvailableAssets,
  forceDeleteReservation,
  getReservation,
  handoverReservation,
  listBoardAudit,
  listBoardReservations,
  one,
  randomId,
  recordHandover,
  rescheduleReservation,
  scanAsset,
  write,
} from "../domain";
import { isRateLimited, jsonError } from "../security";
import { isoTime, type AppContext } from "../validation";

export const boardReservationRoutes = new Hono<AppContext>();

boardReservationRoutes.get("/api/v1/board/pending-count", async (c) => {
  const row = await one<{ count: number }>(
    c.env.CLIENT,
    "SELECT (SELECT COUNT(*) FROM reservations WHERE status='PENDING')+(SELECT COUNT(*) FROM extension_requests WHERE status='PENDING') AS count"
  );
  return c.json({ pending: Number(row?.count ?? 0) });
});

boardReservationRoutes.get("/api/v1/board/dashboard", async (c) =>
  c.json(await boardDashboard(c.env))
);
boardReservationRoutes.get("/api/v1/board/reservations", async (c) => {
  const startStr = c.req.query("start");
  const endStr = c.req.query("end");
  let start: number | undefined;
  let end: number | undefined;
  if (startStr !== undefined || endStr !== undefined) {
    if (
      !startStr ||
      !endStr ||
      !Number.isFinite(Date.parse(startStr)) ||
      !Number.isFinite(Date.parse(endStr))
    ) {
      return jsonError(c, 400, "VALIDATION", "Valid start and end dates are required.");
    }
    start = Date.parse(startStr);
    end = Date.parse(endStr);
    if (start >= end) {
      return jsonError(c, 400, "VALIDATION", "Start date must be before end date.");
    }
  }
  const { offset, limit } = pagination(
    Number(c.req.query("offset") ?? 0),
    Number(c.req.query("limit") ?? 100)
  );
  const state = c.req.query("state");
  if (state !== undefined && state !== "open" && state !== "past")
    return jsonError(c, 400, "VALIDATION", "The state must be open or past.");
  return c.json(await listBoardReservations(c.env, { offset, limit, start, end, state }));
});

boardReservationRoutes.get("/api/v1/board/reservations/:id/borrower", async (c) => {
  const reservation = await getReservation(c.env, c.req.param("id"));
  if (!reservation) return jsonError(c, 404, "NOT_FOUND", "Reservation not found.");
  const userId =
    reservation.borrower.type === "PERSON" ? reservation.borrower.id : reservation.requestedBy.id;
  const [person] = await c.env.DB.select({
    name: schema.authUsers.name,
    email: schema.authUsers.email,
    phone: schema.authUsers.phone,
  })
    .from(schema.authUsers)
    .where(eq(schema.authUsers.id, userId))
    .limit(1);
  if (!person) return jsonError(c, 404, "NOT_FOUND", "Borrower not found.");
  const count = await c.env.CLIENT.execute({
    sql:
      "SELECT COUNT(DISTINCT r.id) AS count FROM reservations r WHERE " +
      (reservation.borrower.type === "PERSON"
        ? "r.borrower_type='PERSON' AND r.borrower_user_id=?"
        : "r.borrower_type='CHAPTER' AND r.chapter_id=?") +
      " AND EXISTS (SELECT 1 FROM reservation_assets ra WHERE ra.reservation_id=r.id AND ra.actual_pickup_at IS NOT NULL)",
    args: [reservation.borrower.id],
  });
  const materials = await c.env.CLIENT.execute({
    sql:
      "SELECT COUNT(CASE WHEN ra.actual_pickup_at IS NOT NULL THEN 1 END) AS collected_count, " +
      "COUNT(CASE WHEN ra.state='BORROWED' THEN 1 END) AS borrowed_count " +
      "FROM reservations r INNER JOIN reservation_assets ra ON ra.reservation_id=r.id WHERE " +
      (reservation.borrower.type === "PERSON"
        ? "r.borrower_type='PERSON' AND r.borrower_user_id=?"
        : "r.borrower_type='CHAPTER' AND r.chapter_id=?"),
    args: [reservation.borrower.id],
  });
  const collectedTotal = Number(materials.rows[0]?.collected_count ?? 0);
  const borrowedNow = Number(materials.rows[0]?.borrowed_count ?? 0);
  return c.json({
    ...person,
    borrowingCount: Number(count.rows[0]?.count ?? 0),
    chapterName: reservation.borrower.type === "CHAPTER" ? reservation.borrower.name : null,
    totalCollected: collectedTotal,
    stillBorrowed: borrowedNow,
  });
});

boardReservationRoutes.get("/api/v1/board/reservations/:id", async (c) => {
  const reservation = await getReservation(c.env, c.req.param("id"), true);
  if (!reservation) return jsonError(c, 404, "NOT_FOUND", "Reservation not found.");
  const candidates = await Promise.all(
    reservation.items.map(async (item) => ({
      lineId: item.lineId,
      assets:
        reservation.status === "APPROVED"
          ? (
              await findAvailableAssets(
                c.env.CLIENT,
                item.equipmentItemId,
                Date.parse(reservation.pickupAt),
                Date.parse(reservation.returnAt)
              )
            )
              .filter(
                (asset) => !item.assignedAssets?.some((collected) => collected.id === asset.id)
              )
              .map((asset) => ({
                id: asset.id,
                assetCode: asset.asset_code,
                serialNumber: asset.serial_number,
                state: asset.state,
              }))
          : [],
    }))
  );
  return c.json({ ...reservation, allocationCandidates: candidates });
});

const assignmentsSchema = z.record(z.string(), z.array(z.string()));
boardReservationRoutes.post("/api/v1/board/reservations/:id/handover", async (c) => {
  const parsed = z
    .object({ assetIds: z.array(z.string().min(1)).min(1).max(500) })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(c, 400, "VALIDATION", "Select the material labels actually handed over.");
  return c.json(
    await handoverReservation(c.env, c.get("actor"), c.req.param("id"), parsed.data.assetIds)
  );
});

boardReservationRoutes.post("/api/v1/board/reservations/:id/record", async (c) => {
  const parsed = z
    .object({
      operation: z.enum(["GIVE", "RETURN"]),
      quantities: z.record(z.string(), z.number().int().min(0).max(100)).optional(),
      damage: z
        .object({
          assetIds: z.array(z.string().min(1)).min(1).max(100),
          note: z.string().trim().min(1).max(500),
          photo: z.string().max(MAX_PHOTO_TEXT).optional(),
        })
        .strict()
        .optional(),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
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
  const parsed = z.object({ assignments: assignmentsSchema.optional() }).safeParse(body);
  if (!parsed.success) return jsonError(c, 400, "VALIDATION", "Asset assignments are invalid.");
  return c.json(
    await approveReservation(c.env, c.get("actor"), c.req.param("id"), parsed.data.assignments)
  );
});

boardReservationRoutes.post("/api/v1/board/reservations/:id/decline", async (c) => {
  const parsed = z
    .object({ reason: z.string().max(300).optional() })
    .safeParse(await c.req.json().catch(() => ({})));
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
  const parsed = z
    .object({ pickupAt: isoTime, returnAt: isoTime, assignments: assignmentsSchema.optional() })
    .safeParse(await c.req.json().catch(() => null));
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
      status: c.req.query("status"),
    })
  );
});

boardReservationRoutes.post("/api/v1/board/scan", async (c) => {
  const actor = c.get("actor");
  if (await isRateLimited(c.env, `scan:${actor.id}`, 180))
    return jsonError(c, 429, "RATE_LIMITED", "Scanner is busy. Wait a moment and try again.");
  const parsed = z
    .object({
      qrToken: z.string().min(1).max(256),
      reservationId: z.string().min(1).optional(),
      operation: z.enum(["CHECKED_OUT", "RETURNED"]).optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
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
  const parsed = z
    .object({ chapterId: z.string().min(1).nullable() })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return jsonError(c, 400, "VALIDATION", "Choose a valid project or team.");
  const reservationId = c.req.param("id");
  const reservation = await getReservation(c.env, reservationId);
  if (!reservation) return jsonError(c, 404, "NOT_FOUND", "Reservation not found.");
  const chapterId = parsed.data.chapterId;
  if (chapterId) {
    const chapter = await c.env.DB.select({ id: schema.chapters.id })
      .from(schema.chapters)
      .where(and(eq(schema.chapters.id, chapterId), eq(schema.chapters.active, true)))
      .limit(1);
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
        reservationId,
      ],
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
        JSON.stringify({ chapterId }),
      ],
    });
  });
  return c.json(await getReservation(c.env, reservationId));
});

boardReservationRoutes.get("/api/v1/board/audit", async (c) =>
  c.json(await listBoardAudit(c.env, pagination(Number(c.req.query("offset") ?? 0))))
);
