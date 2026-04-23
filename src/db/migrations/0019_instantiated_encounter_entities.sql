CREATE TABLE IF NOT EXISTS instantiated_encounter_entities (
  id TEXT PRIMARY KEY,
  encounter_id TEXT NOT NULL,
  blueprint_ref_kind TEXT NOT NULL,
  blueprint_ref_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  summary_json TEXT NOT NULL DEFAULT '[]',
  side_key TEXT,
  module_state_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL CHECK (status IN ('active', 'removed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_instantiated_encounter_entities_encounter
ON instantiated_encounter_entities (encounter_id, status, created_at, id);

CREATE INDEX IF NOT EXISTS idx_instantiated_encounter_entities_blueprint
ON instantiated_encounter_entities (blueprint_ref_kind, blueprint_ref_id);
