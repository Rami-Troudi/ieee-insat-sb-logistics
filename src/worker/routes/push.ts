import { Hono } from "hono";
import { z } from "zod";
import { requireAccount } from "../identity";
import { pushPublicKey, removePushSubscription, savePushSubscription } from "../push";
import { readBody, type AppContext } from "../validation";

const endpoint = z.string().url().max(2000);

export const pushRoutes = new Hono<AppContext>()
  .use("/api/v1/push/*", requireAccount)
  .get("/api/v1/push/key", (c) => c.json({ publicKey: pushPublicKey(c.env) }))
  .post("/api/v1/push/subscription", async (c) => {
    const subscription = await readBody(
      c.req,
      z.object({
        endpoint,
        keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
      }),
      "This browser's notifications are not supported."
    );
    await savePushSubscription(c.env, c.get("actor").id, subscription);
    return c.json({ ok: true }, 201);
  })
  .delete("/api/v1/push/subscription", async (c) => {
    const body = await readBody(c.req, z.object({ endpoint }), "Unknown phone.");
    await removePushSubscription(c.env, c.get("actor").id, body.endpoint);
    return c.json({ ok: true });
  });
