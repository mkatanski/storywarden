CREATE TABLE IF NOT EXISTS runtime_subject_resource_states (
  subject_kind TEXT NOT NULL CHECK (subject_kind IN ('character', 'encounter_entity')),
  subject_id TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  current_value INTEGER NOT NULL CHECK (typeof(current_value) = 'integer' AND current_value >= 0),
  max_value INTEGER NOT NULL CHECK (typeof(max_value) = 'integer' AND max_value >= 0),
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (subject_kind, subject_id, resource_id),
  CHECK (current_value <= max_value)
);

INSERT INTO runtime_subject_resource_states (
  subject_kind,
  subject_id,
  resource_id,
  current_value,
  max_value,
  visibility,
  created_at,
  updated_at
)
SELECT
  'character',
  character_id,
  resource_id,
  current_value,
  max_value,
  visibility,
  created_at,
  updated_at
FROM character_resource_states;

CREATE INDEX IF NOT EXISTS idx_runtime_subject_resource_states_subject
ON runtime_subject_resource_states (subject_kind, subject_id, resource_id);

CREATE TABLE IF NOT EXISTS runtime_subject_effect_states (
  id TEXT PRIMARY KEY,
  subject_kind TEXT NOT NULL CHECK (subject_kind IN ('character', 'encounter_entity')),
  subject_id TEXT NOT NULL,
  effect_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'expired', 'removed', 'superseded')),
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')),
  exclusive_slot_key TEXT,
  duration_json TEXT NOT NULL,
  state_json TEXT NOT NULL DEFAULT '{}',
  applied_at TEXT NOT NULL,
  ended_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO runtime_subject_effect_states (
  id,
  subject_kind,
  subject_id,
  effect_id,
  status,
  visibility,
  exclusive_slot_key,
  duration_json,
  state_json,
  applied_at,
  ended_at,
  created_at,
  updated_at
)
SELECT
  id,
  'character',
  character_id,
  effect_id,
  status,
  visibility,
  exclusive_slot_key,
  duration_json,
  state_json,
  applied_at,
  ended_at,
  created_at,
  updated_at
FROM character_effect_states;

CREATE INDEX IF NOT EXISTS idx_runtime_subject_effect_states_subject
ON runtime_subject_effect_states (subject_kind, subject_id, status, applied_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_runtime_subject_effect_states_active_slot
ON runtime_subject_effect_states (subject_kind, subject_id, exclusive_slot_key)
WHERE status = 'active' AND exclusive_slot_key IS NOT NULL;
