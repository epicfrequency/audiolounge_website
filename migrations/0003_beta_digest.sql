CREATE TABLE beta_digest_state (
  id INTEGER PRIMARY KEY CHECK(id=1),
  last_period_end INTEGER NOT NULL DEFAULT 0,
  next_due_at INTEGER NOT NULL,
  active_report_id TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0
);
INSERT INTO beta_digest_state(id,next_due_at)
VALUES(1,CAST(strftime('%s','now') AS INTEGER)*1000+172800000);
CREATE TABLE beta_digest_reports (
  id TEXT PRIMARY KEY,
  period_start INTEGER NOT NULL,
  period_end INTEGER NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','sending','sent','failed','exhausted')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  resend_id TEXT,
  sent_at INTEGER,
  last_error TEXT
);
