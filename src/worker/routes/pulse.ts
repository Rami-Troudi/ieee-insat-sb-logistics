import { Hono } from "hono";
import { one } from "../domain";
import { requireAccount } from "../identity";
import type { AppContext } from "../validation";

/**
 * A short text that changes whenever something the caller can see has changed. Open pages compare
 * it every few seconds and reload their data only when it differs, which keeps them live without
 * downloading the same lists again and again.
 */
export const pulseRoutes = new Hono<AppContext>().get(
  "/api/v1/pulse",
  requireAccount,
  async (c) => {
    const { id, role } = c.get("actor");
    const row = await one<{ version: string }>(
      c.env.CLIENT,
      role === "USER"
        ? `SELECT (SELECT COUNT(*)||'.'||IFNULL(MAX(updated_at),0) FROM reservations WHERE requested_by_user_id=?1)
          ||'.'||(SELECT IFNULL(MAX(ra.updated_at),0) FROM reservation_assets ra
            JOIN reservations r ON r.id=ra.reservation_id WHERE r.requested_by_user_id=?1)
          ||'.'||(SELECT IFNULL(MAX(created_at),0) FROM notifications WHERE user_id=?1) AS version`
        : `SELECT (SELECT IFNULL(MAX(rowid),0) FROM audit_events)
          ||'.'||(SELECT IFNULL(MAX(created_at),0) FROM notifications WHERE user_id=?1) AS version`,
      [id]
    );
    return c.json({ version: row!.version });
  }
);
