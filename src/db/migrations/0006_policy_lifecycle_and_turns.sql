CREATE TABLE IF NOT EXISTS campaign_policy_versions (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('draft', 'active', 'superseded')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  activated_at TEXT,
  PRIMARY KEY (campaign_id, version)
);

CREATE INDEX IF NOT EXISTS idx_campaign_policy_versions_campaign
ON campaign_policy_versions (campaign_id, version DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_campaign_policy_versions_one_active
ON campaign_policy_versions (campaign_id)
WHERE status = 'active';

INSERT OR IGNORE INTO campaign_policy_versions (
  campaign_id,
  version,
  status,
  created_at,
  activated_at
)
SELECT
  id,
  active_policy_version,
  'active',
  created_at,
  created_at
FROM campaigns
;

CREATE TABLE IF NOT EXISTS turns (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL,
  policy_version_id INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('in_progress', 'completed', 'failed')),
  player_input_event_id INTEGER,
  gm_response_event_id INTEGER,
  started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TEXT,
  UNIQUE (session_id, sequence)
);

CREATE INDEX IF NOT EXISTS idx_turns_session_sequence
ON turns (session_id, sequence DESC);

ALTER TABLE event_log ADD COLUMN turn_id TEXT;
ALTER TABLE event_log ADD COLUMN policy_version_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_event_log_session_turn
ON event_log (session_id, turn_id);
