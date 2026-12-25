import { Hono } from "hono";
import { z } from "zod";
import { pagination } from "../../shared/contracts";
import {
  cancelReservation,
  createReservation,
  forceDeleteReservation,
  getReservation,
  listReservations,
} from "../domain";
import { jsonError } from "../security";
import { isoTime, selectionItems, type AppContext } from "../validation";

export const reservationRoutes = new Hono<AppContext>();

const createReservationSchema = z
  .object({
    borrowerType: z.literal("PERSON").optional(),
    pickupAt: isoTime,
    returnAt: isoTime,
    note: z.string().max(500).optional(),
    items: selectionItems,
  })
  .strict();

reservationRoutes.get("/api/v1/reservations", async (c) =>
  c.json(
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
    returnAt: Date.parse(parsed.data.returnAt),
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
