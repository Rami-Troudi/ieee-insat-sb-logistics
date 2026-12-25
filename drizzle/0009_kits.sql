CREATE TABLE kits (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 200),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX kits_name ON kits(name COLLATE NOCASE);
CREATE TABLE kit_items (
  kit_id TEXT NOT NULL REFERENCES kits(id) ON DELETE CASCADE,
  equipment_item_id TEXT NOT NULL REFERENCES equipment_items(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 100),
  PRIMARY KEY(kit_id,equipment_item_id)
);
CREATE INDEX kit_items_equipment ON kit_items(equipment_item_id);
