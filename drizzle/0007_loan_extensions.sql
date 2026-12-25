CREATE TABLE extension_requests (
  id TEXT PRIMARY KEY NOT NULL,
  reservation_id TEXT NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  previous_return_at INTEGER NOT NULL,
  requested_return_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','DECLINED','CLOSED')),
  reason TEXT CHECK(reason IS NULL OR length(reason) <= 300),
  answered_by_user_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  answered_at INTEGER,
  created_at INTEGER NOT NULL,
  CHECK(requested_return_at > previous_return_at)
);
CREATE INDEX extension_requests_reservation ON extension_requests(reservation_id,created_at);
CREATE UNIQUE INDEX extension_requests_one_pending ON extension_requests(reservation_id) WHERE status='PENDING';
