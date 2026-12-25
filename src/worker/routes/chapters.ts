import { Hono } from "hono";
import { z } from "zod";
import { asc } from "drizzle-orm";
import { schema } from "../database";
import { randomId, write } from "../domain";
import { DomainError, jsonError } from "../security";
import type { AppContext } from "../validation";

export const chapterRoutes = new Hono<AppContext>();

chapterRoutes.get("/api/v1/board/chapters", async (c) => {
  const chapters = await c.env.DB.select().from(schema.chapters).orderBy(asc(schema.chapters.name));
  return c.json(chapters);
});

chapterRoutes.post("/api/v1/board/chapters", async (c) => {
  const parsed = z
    .object({
      name: z.string().trim().min(1).max(120),
      shortCode: z
        .string()
        .trim()
        .min(2)
        .max(24)
        .regex(/^[A-Za-z0-9-]+$/),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(c, 400, "VALIDATION", "Enter a chapter name and short code.");
  const timestamp = Date.now();
  const chapterId = randomId("chapter");
  await write(c.env, async (tx) => {
    await tx.execute({
      sql: "INSERT INTO chapters(id,name,short_code,active,created_at,updated_at) VALUES(?,?,?,1,?,?)",
      args: [
        chapterId,
        parsed.data.name,
        parsed.data.shortCode.toUpperCase(),
        timestamp,
        timestamp,
      ],
    });
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,'CHAPTER',?,'CHAPTER_CREATED',?,'{}')",
      args: [randomId("audit"), c.get("actor").id, chapterId, timestamp],
    });
  });
  return c.json(
    { id: chapterId, ...parsed.data, shortCode: parsed.data.shortCode.toUpperCase(), active: true },
    201
  );
});

chapterRoutes.patch("/api/v1/board/chapters/:id", async (c) => {
  const parsed = z
    .object({ active: z.boolean() })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(c, 400, "VALIDATION", "Choose whether this chapter is active.");
  await write(c.env, async (tx) => {
    const result = await tx.execute({
      sql: "UPDATE chapters SET active=?,updated_at=? WHERE id=?",
      args: [parsed.data.active ? 1 : 0, Date.now(), c.req.param("id")],
    });
    if (!result.rowsAffected) throw new DomainError(404, "NOT_FOUND", "Chapter not found.");
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,'CHAPTER',?,'CHAPTER_UPDATED',?,?)",
      args: [
        randomId("audit"),
        c.get("actor").id,
        c.req.param("id"),
        Date.now(),
        JSON.stringify(parsed.data),
      ],
    });
  });
  return c.json({ ok: true });
});

chapterRoutes.delete("/api/v1/board/chapters/:id", async (c) => {
  const id = c.req.param("id");
  await write(c.env, async (tx) => {
    const reservations = await tx.execute({
      sql: "SELECT id FROM reservations WHERE chapter_id=? LIMIT 1",
      args: [id],
    });
    if (reservations.rows.length)
      throw new DomainError(
        409,
        "RESERVATION_CONFLICT",
        "Cannot delete a chapter that has reservations. Deactivate it instead."
      );
    const result = await tx.execute({ sql: "DELETE FROM chapters WHERE id=?", args: [id] });
    if (!result.rowsAffected) throw new DomainError(404, "NOT_FOUND", "Chapter not found.");
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,'CHAPTER',?,'CHAPTER_DELETED',?,'{}')",
      args: [randomId("audit"), c.get("actor").id, id, Date.now()],
    });
  });
  return c.json({ ok: true });
});
