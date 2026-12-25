import { Hono } from "hono";
import { z } from "zod";
import { checkSelection, listCatalogue } from "../domain";
import { jsonError } from "../security";
import { currentStock, freeUnits } from "../stock";
import { intervalFromQuery, isoTime, selectionItems, type AppContext } from "../validation";

export const catalogueRoutes = new Hono<AppContext>();

catalogueRoutes.get("/api/v1/catalogue", async (c) => {
  const { pickupAt, returnAt } = intervalFromQuery(new URL(c.req.url).searchParams);
  return c.json(await listCatalogue(c.env, pickupAt, returnAt));
});

catalogueRoutes.get("/api/v1/equipment/:id/availability", async (c) => {
  const { pickupAt, returnAt } = intervalFromQuery(new URL(c.req.url).searchParams);
  const stock = await currentStock(c.env);
  const id = c.req.param("id");
  if (!stock.has(id)) return jsonError(c, 404, "NOT_FOUND", "Equipment not found.");
  return c.json({ available: freeUnits(stock, id, pickupAt, returnAt) > 0 });
});

catalogueRoutes.post("/api/v1/availability", async (c) => {
  const parsed = z
    .object({ pickupAt: isoTime, returnAt: isoTime, items: selectionItems })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return jsonError(c, 400, "VALIDATION", "Check the selected quantities.");
  const pickupAt = Date.parse(parsed.data.pickupAt);
  const returnAt = Date.parse(parsed.data.returnAt);
  if (pickupAt >= returnAt)
    return jsonError(c, 400, "INVALID_TIME_RANGE", "Choose a pickup time before the return time.");
  return c.json(await checkSelection(c.env, pickupAt, returnAt, parsed.data.items));
});
