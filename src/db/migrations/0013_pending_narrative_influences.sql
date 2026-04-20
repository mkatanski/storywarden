CREATE TABLE IF NOT EXISTS pending_narrative_influences (
  explanation_ref TEXT PRIMARY KEY,
  turn_id TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
  policy_version_id INTEGER NOT NULL,
  state_ids_json TEXT NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')),
  decision_kind TEXT NOT NULL CHECK (decision_kind = 'narrative_influence'),
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_pending_narrative_influences_turn
ON pending_narrative_influences (turn_id, created_at ASC, explanation_ref ASC);
