import { pagination } from "../../shared/contracts";
import { Hono } from "hono";
import { and, desc, eq } from "drizzle-orm";
import { schema } from "../database";
import { refreshReturnNotificationsForUser } from "../domain";
import { requireAccount } from "../identity";
import type { AppContext } from "../validation";

export const notificationRoutes = new Hono<AppContext>();

notificationRoutes.use("/api/v1/notifications", requireAccount);
notificationRoutes.use("/api/v1/notifications/*", requireAccount);

notificationRoutes.get("/api/v1/notifications", async (c) => {
  const actor = c.get("actor");
  const { offset, limit } = pagination(
    Number(c.req.query("offset") ?? 0),
    Number(c.req.query("limit") ?? 100)
  );
  const notifications = await c.env.DB.select({
    id: schema.notifications.id,
    type: schema.notifications.type,
    title: schema.notifications.title,
    message: schema.notifications.message,
    reservationId: schema.notifications.reservationId,
    readAt: schema.notifications.readAt,
    createdAt: schema.notifications.createdAt,
  })
    .from(schema.notifications)
    .where(eq(schema.notifications.userId, actor.id))
    .orderBy(desc(schema.notifications.createdAt))
    .offset(offset)
    .limit(limit);
  return c.json(notifications);
});

notificationRoutes.get("/api/v1/notifications/summary", async (c) => {
  const actor = c.get("actor");
  const rows = await c.env.CLIENT.execute({
    sql: "SELECT COUNT(*) AS total, SUM(CASE WHEN read_at IS NULL THEN 1 ELSE 0 END) AS unread FROM notifications WHERE user_id=?",
    args: [actor.id],
  });
  const row = rows.rows[0];
  return c.json({
    total: Number(row?.total ?? 0),
    unread: Number(row?.unread ?? 0),
  });
});

notificationRoutes.post("/api/v1/notifications/refresh", async (c) => {
  const actor = c.get("actor");
  const created =
    actor.role === "USER" ? await refreshReturnNotificationsForUser(c.env, actor.id) : 0;
  return c.json({ ok: true, notificationsCreated: created });
});

notificationRoutes.patch("/api/v1/notifications/read-all", async (c) => {
  const actor = c.get("actor");
  const result = await c.env.CLIENT.execute({
    sql: "UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL",
    args: [Date.now(), actor.id],
  });
  return c.json({ ok: true, changes: result.rowsAffected });
});

notificationRoutes.patch("/api/v1/notifications/:id/read", async (c) => {
  const actor = c.get("actor");
  const result = await c.env.DB.update(schema.notifications)
    .set({ readAt: Date.now() })
    .where(
      and(eq(schema.notifications.id, c.req.param("id")), eq(schema.notifications.userId, actor.id))
    );
  return c.json({ ok: true, changes: result.rowsAffected });
});
