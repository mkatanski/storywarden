ALTER TABLE sessions ADD COLUMN status TEXT NOT NULL DEFAULT 'open'
  CHECK (status IN ('open', 'closed'));

ALTER TABLE sessions ADD COLUMN closed_at TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_one_open_per_campaign
ON sessions (campaign_id)
WHERE status = 'open';
