CREATE TABLE beta_applications (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  platform TEXT NOT NULL CHECK(platform IN ('macos','ios','both')),
  answers TEXT NOT NULL,
  agreement_version TEXT NOT NULL,
  agreed INTEGER NOT NULL CHECK(agreed = 1),
  email_status TEXT NOT NULL DEFAULT 'pending' CHECK(email_status IN ('pending','sending','sent','failed','exhausted')),
  email_attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER NOT NULL DEFAULT 0,
  resend_id TEXT,
  sent_at INTEGER,
  last_error TEXT
);
CREATE INDEX beta_mail_queue ON beta_applications(email_status, next_attempt_at);
-- Short-lived HMAC identifiers only; never store raw IP addresses.
CREATE TABLE beta_rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
