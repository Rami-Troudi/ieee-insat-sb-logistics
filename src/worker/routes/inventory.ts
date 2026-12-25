import { Hono } from "hono";
import { z } from "zod";
import { asc, eq } from "drizzle-orm";
import { siteOrigin } from "../auth";
import { openDamage, resolveDamage } from "../damage";
import { schema } from "../database";
import { assertCanReduceCapacity, createQrToken, one, randomId, write } from "../domain";
import { DomainError, jsonError } from "../security";
import type { AppContext } from "../validation";

export const inventoryRoutes = new Hono<AppContext>();

inventoryRoutes.get("/api/v1/board/inventory", async (c) => {
  const origin = siteOrigin(c.env, c.req.url);
  const equipment = await c.env.DB.select({
    id: schema.equipmentItems.id,
    name: schema.equipmentItems.name,
    description: schema.equipmentItems.description,
    category: schema.equipmentItems.category,
    imageUrl: schema.equipmentItems.imageUrl,
    active: schema.equipmentItems.active,
  })
    .from(schema.equipmentItems)
    .orderBy(asc(schema.equipmentItems.category), asc(schema.equipmentItems.name));
  const assets = await c.env.CLIENT.execute({
    sql: `SELECT a.id,a.equipment_item_id AS equipmentItemId,a.asset_code AS assetCode,a.qr_token AS qrToken,
                 a.serial_number AS serialNumber,a.state,a.active,a.last_scan_at AS lastScanAt,e.name AS equipmentName
            FROM assets a INNER JOIN equipment_items e ON e.id=a.equipment_item_id ORDER BY e.name,a.asset_code`,
  });
  const grouped = new Map(
    equipment.map((item) => [item.id, { ...item, assets: [] as Array<Record<string, unknown>> }])
  );
  const assignments = await c.env.CLIENT
    .execute(`SELECT ra.asset_id,r.pickup_at AS pickupAt,r.return_at AS returnAt,
    CASE WHEN r.borrower_type='PERSON' THEN u.name ELSE ch.name END AS borrowerName
    FROM reservation_assets ra JOIN reservations r ON r.id=ra.reservation_id
    LEFT JOIN user u ON u.id=r.borrower_user_id LEFT JOIN chapters ch ON ch.id=r.chapter_id
    WHERE ra.state IN ('RESERVED','BORROWED') AND r.status IN ('APPROVED','CANCELLED') ORDER BY r.pickup_at`);
  const damage = await openDamage(c.env);
  const nextByAsset = new Map<string, Record<string, unknown>>();
  for (const assignment of assignments.rows)
    if (!nextByAsset.has(String(assignment.asset_id)))
      nextByAsset.set(String(assignment.asset_id), assignment);
  for (const raw of assets.rows as unknown as Array<Record<string, unknown>>) {
    const item = grouped.get(String(raw.equipmentItemId));
    if (!item) continue;
    const nextReservation = nextByAsset.get(String(raw.id));
    item.assets.push({
      id: raw.id,
      assetCode: raw.assetCode,
      qrUrl: new URL(`/scan/${String(raw.qrToken)}`, origin).toString(),
      serialNumber: raw.serialNumber,
      state: raw.state,
      active: Boolean(raw.active),
      damage: damage.get(String(raw.id)) ?? null,
      nextReservation: nextReservation
        ? {
            pickupAt: new Date(Number(nextReservation.pickupAt)).toISOString(),
            returnAt: new Date(Number(nextReservation.returnAt)).toISOString(),
            borrowerName: nextReservation.borrowerName,
          }
        : null,
    });
  }
  return c.json([...grouped.values()]);
});

const equipmentSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    description: z.string().max(1000).default(""),
    category: z.string().trim().min(1).max(80),
    imageUrl: z
      .url({ protocol: /^https$/ })
      .max(1000)
      .nullable()
      .optional(),
  })
  .strict();

inventoryRoutes.post("/api/v1/board/equipment", async (c) => {
  const parsed = equipmentSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(
      c,
      400,
      "VALIDATION",
      parsed.error.issues[0]?.message ?? "Equipment details are invalid."
    );
  const timestamp = Date.now();
  const itemId = randomId("equipment");
  await write(c.env, async (tx) => {
    await tx.execute({
      sql: "INSERT INTO equipment_items(id,name,description,category,image_url,active,created_at,updated_at) VALUES(?,?,?,?,?,1,?,?)",
      args: [
        itemId,
        parsed.data.name,
        parsed.data.description,
        parsed.data.category,
        parsed.data.imageUrl ?? null,
        timestamp,
        timestamp,
      ],
    });
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
      args: [
        randomId("audit"),
        c.get("actor").id,
        "EQUIPMENT",
        itemId,
        "EQUIPMENT_CREATED",
        timestamp,
        "{}",
      ],
    });
  });
  return c.json({ id: itemId, ...parsed.data, active: true, assets: [] }, 201);
});

inventoryRoutes.patch("/api/v1/board/equipment/:id", async (c) => {
  const parsed = z
    .object({ active: z.boolean() })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return jsonError(c, 400, "VALIDATION", "Choose whether this equipment is active.");
  const id = c.req.param("id");

  return c.json(
    await write(c.env, async (tx) => {
      const equipment = await one<{ id: string; active: number }>(
        tx,
        "SELECT id, active FROM equipment_items WHERE id=?",
        [id]
      );
      if (!equipment) throw new DomainError(404, "NOT_FOUND", "Equipment not found.");

      if (!parsed.data.active && equipment.active) {
        const capacityRow = await one<{ count: number }>(
          tx,
          "SELECT COUNT(*) AS count FROM assets WHERE equipment_item_id=? AND active=1 AND state NOT IN ('OUT_OF_SERVICE','RETIRED')",
          [id]
        );
        const usableCount = Number(capacityRow?.count ?? 0);
        await assertCanReduceCapacity(tx, id, usableCount, "deactivate this equipment");
      }

      const timestamp = Date.now();
      await tx.execute({
        sql: "UPDATE equipment_items SET active=?, updated_at=? WHERE id=?",
        args: [parsed.data.active ? 1 : 0, timestamp, id],
      });
      await tx.execute({
        sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
        args: [
          randomId("audit"),
          c.get("actor").id,
          "EQUIPMENT",
          id,
          parsed.data.active ? "EQUIPMENT_ACTIVATED" : "EQUIPMENT_DISABLED",
          timestamp,
          JSON.stringify({ active: parsed.data.active }),
        ],
      });
      return { ok: true };
    })
  );
});

inventoryRoutes.delete("/api/v1/board/equipment/:id", async (c) => {
  const id = c.req.param("id");

  return c.json(
    await write(c.env, async (tx) => {
      const equipment = await one<{ id: string }>(tx, "SELECT id FROM equipment_items WHERE id=?", [
        id,
      ]);
      if (!equipment) throw new DomainError(404, "NOT_FOUND", "Equipment not found.");

      const borrowed = await one<{ count: number }>(
        tx,
        "SELECT COUNT(*) AS count FROM assets WHERE equipment_item_id=? AND state='BORROWED'",
        [id]
      );
      if (Number(borrowed?.count ?? 0) > 0) {
        throw new DomainError(
          409,
          "RESERVATION_CONFLICT",
          "Cannot delete equipment while some of its assets are currently borrowed."
        );
      }

      const capacityRow = await one<{ count: number }>(
        tx,
        "SELECT COUNT(*) AS count FROM assets WHERE equipment_item_id=? AND active=1 AND state NOT IN ('OUT_OF_SERVICE','RETIRED')",
        [id]
      );
      const usableCount = Number(capacityRow?.count ?? 0);
      await assertCanReduceCapacity(tx, id, usableCount, "delete this equipment");

      const lines = await one<{ count: number }>(
        tx,
        "SELECT COUNT(*) AS count FROM reservation_lines WHERE equipment_item_id=?",
        [id]
      );
      if (Number(lines?.count ?? 0) > 0) {
        throw new DomainError(
          409,
          "RESERVATION_CONFLICT",
          "Cannot delete equipment associated with existing reservations."
        );
      }

      await tx.execute({ sql: "DELETE FROM assets WHERE equipment_item_id=?", args: [id] });
      await tx.execute({ sql: "DELETE FROM equipment_items WHERE id=?", args: [id] });
      await tx.execute({
        sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
        args: [
          randomId("audit"),
          c.get("actor").id,
          "EQUIPMENT",
          id,
          "EQUIPMENT_DELETED",
          Date.now(),
          "{}",
        ],
      });
      return { ok: true };
    })
  );
});

inventoryRoutes.post("/api/v1/board/equipment/:id/assets", async (c) => {
  const parsed = z
    .object({
      assetCode: z.string().trim().min(1).max(80),
      serialNumber: z.string().trim().max(120).nullable().optional(),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return jsonError(c, 400, "VALIDATION", "Enter a valid asset code.");
  const equipment = await c.env.DB.select({
    id: schema.equipmentItems.id,
    active: schema.equipmentItems.active,
    name: schema.equipmentItems.name,
  })
    .from(schema.equipmentItems)
    .where(eq(schema.equipmentItems.id, c.req.param("id")))
    .limit(1);
  if (!equipment[0] || !equipment[0].active)
    return jsonError(c, 404, "NOT_FOUND", "Active equipment was not found.");
  const origin = siteOrigin(c.env, c.req.url);
  const assetId = randomId("asset");
  const qrToken = createQrToken();
  const timestamp = Date.now();
  await write(c.env, async (tx) => {
    await tx.execute({
      sql: "INSERT INTO assets(id,equipment_item_id,asset_code,qr_token,serial_number,state,active,created_at,updated_at) VALUES(?,?,?,?,?,'AVAILABLE',1,?,?)",
      args: [
        assetId,
        c.req.param("id"),
        parsed.data.assetCode,
        qrToken,
        parsed.data.serialNumber ?? null,
        timestamp,
        timestamp,
      ],
    });
    await tx.execute({
      sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
      args: [
        randomId("audit"),
        c.get("actor").id,
        "ASSET",
        assetId,
        "ASSET_CREATED",
        timestamp,
        JSON.stringify({ assetCode: parsed.data.assetCode }),
      ],
    });
  });
  return c.json(
    {
      id: assetId,
      assetCode: parsed.data.assetCode,
      qrUrl: new URL(`/scan/${qrToken}`, origin).toString(),
      state: "AVAILABLE",
      active: true,
    },
    201
  );
});

inventoryRoutes.patch("/api/v1/board/assets/:id", async (c) => {
  const parsed = z
    .object({ state: z.enum(["AVAILABLE", "OUT_OF_SERVICE", "RETIRED"]) })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return jsonError(c, 400, "VALIDATION", "Choose a valid asset state.");
  const assetId = c.req.param("id");

  return c.json(
    await write(c.env, async (tx) => {
      const asset = await one<{
        id: string;
        equipment_item_id: string;
        state: string;
        active: number;
      }>(tx, "SELECT id, equipment_item_id, state, active FROM assets WHERE id=?", [assetId]);
      if (!asset) throw new DomainError(404, "NOT_FOUND", "Asset not found.");
      if (asset.state === "BORROWED") {
        throw new DomainError(
          409,
          "RESERVATION_CONFLICT",
          "Return the asset before changing its state."
        );
      }
      if (asset.state === "RETIRED" && parsed.data.state !== "RETIRED") {
        throw new DomainError(409, "INVALID_ASSET", "Retired assets cannot be restored.");
      }

      if (
        asset.active &&
        asset.state === "AVAILABLE" &&
        ["OUT_OF_SERVICE", "RETIRED"].includes(parsed.data.state)
      ) {
        await assertCanReduceCapacity(
          tx,
          asset.equipment_item_id,
          1,
          parsed.data.state === "RETIRED" ? "retire this asset" : "mark this asset out of service"
        );
      }

      const timestamp = Date.now();
      await tx.execute({
        sql: "UPDATE assets SET state=?, active=?, updated_at=? WHERE id=?",
        args: [parsed.data.state, parsed.data.state !== "RETIRED" ? 1 : 0, timestamp, assetId],
      });
      if (parsed.data.state !== "OUT_OF_SERVICE")
        await resolveDamage(tx, assetId, c.get("actor").id);
      await tx.execute({
        sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
        args: [
          randomId("audit"),
          c.get("actor").id,
          "ASSET",
          assetId,
          parsed.data.state === "RETIRED" ? "ASSET_DISABLED" : "ASSET_STATE_CHANGED",
          timestamp,
          JSON.stringify({ state: parsed.data.state }),
        ],
      });
      return { ok: true };
    })
  );
});

inventoryRoutes.delete("/api/v1/board/assets/:id", async (c) => {
  const assetId = c.req.param("id");

  return c.json(
    await write(c.env, async (tx) => {
      const asset = await one<{
        id: string;
        equipment_item_id: string;
        state: string;
        active: number;
      }>(tx, "SELECT id, equipment_item_id, state, active FROM assets WHERE id=?", [assetId]);
      if (!asset) throw new DomainError(404, "NOT_FOUND", "Asset not found.");
      if (asset.state === "BORROWED") {
        throw new DomainError(
          409,
          "RESERVATION_CONFLICT",
          "Cannot delete an asset that is currently borrowed."
        );
      }

      if (asset.active && asset.state === "AVAILABLE") {
        await assertCanReduceCapacity(tx, asset.equipment_item_id, 1, "delete this asset");
      }

      await tx.execute({ sql: "DELETE FROM assets WHERE id=?", args: [assetId] });
      await tx.execute({
        sql: "INSERT INTO audit_events(id,actor_user_id,entity_type,entity_id,action,created_at,data) VALUES(?,?,?,?,?,?,?)",
        args: [
          randomId("audit"),
          c.get("actor").id,
          "ASSET",
          assetId,
          "ASSET_DELETED",
          Date.now(),
          "{}",
        ],
      });
      return { ok: true };
    })
  );
});
