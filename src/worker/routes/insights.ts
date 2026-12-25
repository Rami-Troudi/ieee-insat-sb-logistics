import { Hono } from "hono";
import { damagePhoto } from "../damage";
import { statistics } from "../insights";
import { DomainError } from "../security";
import type { AppContext } from "../validation";

export const insightRoutes = new Hono<AppContext>()
  .get("/api/v1/board/statistics", async (c) => {
    const days = Number(c.req.query("days") ?? 90);
    if (![30, 90, 365].includes(days))
      throw new DomainError(400, "VALIDATION", "Choose 30, 90 or 365 days.");
    return c.json(await statistics(c.env, days));
  })
  .get("/api/v1/board/damage/:id/photo", async (c) =>
    c.body(await damagePhoto(c.env, c.req.param("id")), 200, { "Content-Type": "image/jpeg" })
  );
