-- Photos have their own table so that listing reports never loads image data.
CREATE TABLE damage_photos (
  id TEXT PRIMARY KEY NOT NULL,
  data BLOB NOT NULL CHECK(length(data) <= 512000),
  created_at INTEGER NOT NULL
);
CREATE TABLE damage_reports (
  id TEXT PRIMARY KEY NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  reservation_id TEXT NOT NULL REFERENCES reservations(id) ON DELETE RESTRICT,
  reported_by_user_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  note TEXT NOT NULL CHECK(length(note) BETWEEN 1 AND 500),
  photo_id TEXT REFERENCES damage_photos(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER,
  resolved_by_user_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  UNIQUE(reservation_id,asset_id)
);
CREATE INDEX damage_reports_asset ON damage_reports(asset_id,resolved_at);
