CREATE TABLE IF NOT EXISTS character_resource_states (
  character_id TEXT NOT NULL REFERENCES runtime_characters(id) ON DELETE CASCADE,
  resource_id TEXT NOT NULL,
  current_value INTEGER NOT NULL CHECK (typeof(current_value) = 'integer' AND current_value >= 0),
  max_value INTEGER NOT NULL CHECK (typeof(max_value) = 'integer' AND max_value >= 0),
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (character_id, resource_id),
  CHECK (current_value <= max_value)
);

CREATE INDEX IF NOT EXISTS idx_character_resource_states_character
ON character_resource_states (character_id);

CREATE TABLE IF NOT EXISTS character_effect_states (
  id TEXT PRIMARY KEY,
  character_id TEXT NOT NULL REFERENCES runtime_characters(id) ON DELETE CASCADE,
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

CREATE INDEX IF NOT EXISTS idx_character_effect_states_character
ON character_effect_states (character_id, status, applied_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_character_effect_states_active_slot
ON character_effect_states (character_id, exclusive_slot_key)
WHERE status = 'active' AND exclusive_slot_key IS NOT NULL;
