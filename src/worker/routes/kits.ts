import { Hono } from "hono";
import { z } from "zod";
import { deleteKit, listBoardKits, listKits, saveKit } from "../kits";
import { intervalFromQuery, readBody, selectionItems, type AppContext } from "../validation";

const kit = z
  .object({
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(200).default(""),
    items: selectionItems,
  })
  .strict();
const message = "Give the kit a name and at least one item.";

export const kitRoutes = new Hono<AppContext>()
  .get("/api/v1/kits", async (c) => {
    const { pickupAt, returnAt } = intervalFromQuery(new URL(c.req.url).searchParams);
    return c.json(await listKits(c.env, pickupAt, returnAt));
  })
  .get("/api/v1/board/kits", async (c) => c.json(await listBoardKits(c.env)))
  .post("/api/v1/board/kits", async (c) =>
    c.json(await saveKit(c.env, c.get("actor"), await readBody(c.req, kit, message)), 201)
  )
  .put("/api/v1/board/kits/:id", async (c) =>
    c.json(
      await saveKit(c.env, c.get("actor"), await readBody(c.req, kit, message), c.req.param("id"))
    )
  )
  .delete("/api/v1/board/kits/:id", async (c) =>
    c.json(await deleteKit(c.env, c.get("actor"), c.req.param("id")))
  );
