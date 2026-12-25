import { Hono } from "hono";
import { z } from "zod";
import { answerExtension, requestExtension } from "../extensions";
import { isoTime, readBody, type AppContext } from "../validation";

export const extensionRoutes = new Hono<AppContext>()
  .post("/api/v1/reservations/:id/extension", async (c) => {
    const { returnAt } = await readBody(
      c.req,
      z.object({ returnAt: isoTime }).strict(),
      "Choose a new return time."
    );
    return c.json(
      await requestExtension(c.env, c.get("actor"), c.req.param("id"), Date.parse(returnAt))
    );
  })
  .post("/api/v1/board/reservations/:id/extension", async (c) => {
    const { approve, reason } = await readBody(
      c.req,
      z.object({ approve: z.boolean(), reason: z.string().max(300).optional() }).strict(),
      "Approve or decline, with a reason under 300 characters."
    );
    return c.json(await answerExtension(c.env, c.get("actor"), c.req.param("id"), approve, reason));
  });
