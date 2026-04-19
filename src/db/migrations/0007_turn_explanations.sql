CREATE TABLE IF NOT EXISTS turn_explanations (
  explanation_ref TEXT PRIMARY KEY,
  event_log_id INTEGER NOT NULL REFERENCES event_log(id) ON DELETE CASCADE,
  turn_id TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
  policy_version_id INTEGER NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')),
  decision_kind TEXT NOT NULL,
  summary TEXT NOT NULL,
  outcome_event_id INTEGER REFERENCES event_log(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_turn_explanations_turn
ON turn_explanations (turn_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_turn_explanations_visibility
ON turn_explanations (visibility, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_turn_explanations_one_per_event
ON turn_explanations (event_log_id);
