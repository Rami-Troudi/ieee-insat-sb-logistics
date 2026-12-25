import type { KitDTO } from "../shared/contracts";
import type { CurrentUser, Env } from "./env";
import { audit, one, randomId, rows, write, type SqlExecutor } from "./domain";
import { DomainError } from "./security";
import { currentStock, freeUnits } from "./stock";

export interface KitInput {
  name: string;
  description: string;
  items: Array<{ equipmentItemId: string; quantity: number }>;
}

type KitContent = Omit<KitDTO, "available" | "items"> & {
  items: Array<KitDTO["items"][number] & { active: boolean }>;
};

async function readKits(tx: SqlExecutor): Promise<KitContent[]> {
  const found = await rows<{
    id: string;
    name: string;
    description: string;
    equipment_item_id: string | null;
    equipment_name: string;
    active: number;
    quantity: number;
  }>(
    tx,
    `SELECT k.id,k.name,k.description,i.equipment_item_id,i.quantity,e.name AS equipment_name,e.active
       FROM kits k LEFT JOIN kit_items i ON i.kit_id=k.id
       LEFT JOIN equipment_items e ON e.id=i.equipment_item_id
      ORDER BY k.name,e.name`
  );
  const kits = new Map<string, KitContent>();
  for (const row of found) {
    const kit = kits.get(row.id) ?? {
      id: row.id,
      name: row.name,
      description: row.description,
      items: [],
    };
    kits.set(row.id, kit);
    if (row.equipment_item_id)
      kit.items.push({
        equipmentItemId: row.equipment_item_id,
        name: row.equipment_name,
        quantity: Number(row.quantity),
        active: Boolean(row.active),
      });
  }
  return [...kits.values()];
}

const publicItem = ({ equipmentItemId, name, quantity }: KitDTO["items"][number]) => ({
  equipmentItemId,
  name,
  quantity,
});

/** Kits for the catalogue. `available` means every item, in its full quantity, for these dates. */
export async function listKits(env: Env, pickupAt: number, returnAt: number): Promise<KitDTO[]> {
  const [kits, stock] = await Promise.all([readKits(env.CLIENT), currentStock(env)]);
  return kits
    .filter((kit) => kit.items.length)
    .map((kit) => ({
      ...kit,
      items: kit.items.map(publicItem),
      available: kit.items.every(
        (item) =>
          item.active && item.quantity <= freeUnits(stock, item.equipmentItemId, pickupAt, returnAt)
      ),
    }));
}

export const listBoardKits = (env: Env) => readKits(env.CLIENT);

export async function saveKit(env: Env, actor: CurrentUser, input: KitInput, kitId?: string) {
  const id = kitId ?? randomId("kit");
  await write(env, async (tx) => {
    if (kitId && !(await one(tx, "SELECT id FROM kits WHERE id=?", [kitId])))
      throw new DomainError(404, "NOT_FOUND", "Kit not found.");
    if (
      await one(tx, "SELECT id FROM kits WHERE name=? COLLATE NOCASE AND id<>?", [input.name, id])
    )
      throw new DomainError(409, "CONFLICT", "Another kit already has this name.");
    const ids = input.items.map((item) => item.equipmentItemId);
    if (new Set(ids).size !== ids.length)
      throw new DomainError(400, "VALIDATION", "Each item can appear only once in a kit.");
    for (const equipmentId of ids)
      if (!(await one(tx, "SELECT id FROM equipment_items WHERE id=?", [equipmentId])))
        throw new DomainError(400, "VALIDATION", "One of the items no longer exists.");

    const now = Date.now();
    await tx.execute({
      sql: `INSERT INTO kits(id,name,description,created_at,updated_at) VALUES(?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,updated_at=excluded.updated_at`,
      args: [id, input.name, input.description, now, now],
    });
    await tx.execute({ sql: "DELETE FROM kit_items WHERE kit_id=?", args: [id] });
    for (const item of input.items)
      await tx.execute({
        sql: "INSERT INTO kit_items(kit_id,equipment_item_id,quantity) VALUES(?,?,?)",
        args: [id, item.equipmentItemId, item.quantity],
      });
    await audit(tx, actor.id, "KIT", id, kitId ? "KIT_UPDATED" : "KIT_CREATED", {
      name: input.name,
    });
  });
  return { id };
}

export async function deleteKit(env: Env, actor: CurrentUser, kitId: string) {
  return write(env, async (tx) => {
    const kit = await one<{ name: string }>(tx, "SELECT name FROM kits WHERE id=?", [kitId]);
    if (!kit) throw new DomainError(404, "NOT_FOUND", "Kit not found.");
    await tx.execute({ sql: "DELETE FROM kits WHERE id=?", args: [kitId] });
    await audit(tx, actor.id, "KIT", kitId, "KIT_DELETED", { name: kit.name });
    return { ok: true };
  });
}
