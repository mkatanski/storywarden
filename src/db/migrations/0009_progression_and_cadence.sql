CREATE TABLE IF NOT EXISTS progression_records (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('session', 'encounter', 'combatant', 'character')),
  scope_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  origin_turn_id TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
  origin_policy_version_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (session_id, sequence)
);

CREATE INDEX IF NOT EXISTS idx_progression_records_session_sequence
ON progression_records (session_id, sequence ASC);

CREATE TABLE IF NOT EXISTS session_cadence_state (
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  active_encounter_id TEXT,
  active_travel_state_id TEXT,
  active_rest_state_id TEXT,
  last_progression_sequence INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS progression_elapsed_state (
  scope_type TEXT NOT NULL CHECK (scope_type IN ('session', 'encounter', 'combatant', 'character')),
  scope_id TEXT NOT NULL,
  unit TEXT NOT NULL,
  total_amount INTEGER NOT NULL CHECK (typeof(total_amount) = 'integer' AND total_amount >= 0),
  PRIMARY KEY (scope_type, scope_id, unit)
);

CREATE TABLE IF NOT EXISTS progression_counter_state (
  scope_type TEXT NOT NULL CHECK (scope_type IN ('session', 'encounter', 'combatant', 'character')),
  scope_id TEXT NOT NULL,
  counter_key TEXT NOT NULL,
  value INTEGER NOT NULL CHECK (typeof(value) = 'integer' AND value >= 0),
  PRIMARY KEY (scope_type, scope_id, counter_key)
);

CREATE TABLE IF NOT EXISTS encounter_states (
  encounter_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('active', 'ended')),
  active_combatant_id TEXT,
  active_turn_number INTEGER NOT NULL DEFAULT 0 CHECK (typeof(active_turn_number) = 'integer' AND active_turn_number >= 0),
  initiative_order_version INTEGER CHECK (initiative_order_version IS NULL OR (typeof(initiative_order_version) = 'integer' AND initiative_order_version >= 0))
);

CREATE INDEX IF NOT EXISTS idx_encounter_states_session
ON encounter_states (session_id, status);

CREATE TABLE IF NOT EXISTS encounter_combatant_states (
  encounter_id TEXT NOT NULL REFERENCES encounter_states(encounter_id) ON DELETE CASCADE,
  combatant_id TEXT NOT NULL,
  character_id TEXT,
  display_name TEXT NOT NULL,
  side_key TEXT,
  participation_status TEXT NOT NULL CHECK (participation_status IN ('active', 'removed', 'defeated')),
  initiative_rank INTEGER CHECK (initiative_rank IS NULL OR (typeof(initiative_rank) = 'integer' AND initiative_rank >= 1)),
  initiative_score INTEGER,
  tie_breaker INTEGER,
  PRIMARY KEY (encounter_id, combatant_id)
);

CREATE INDEX IF NOT EXISTS idx_encounter_combatant_states_character
ON encounter_combatant_states (character_id);

CREATE TABLE IF NOT EXISTS combatant_slot_states (
  encounter_id TEXT NOT NULL REFERENCES encounter_states(encounter_id) ON DELETE CASCADE,
  combatant_id TEXT NOT NULL,
  slot_key TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open', 'consumed', 'unavailable')),
  PRIMARY KEY (encounter_id, combatant_id, slot_key)
);

CREATE TABLE IF NOT EXISTS travel_states (
  travel_state_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  pace_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'ended')),
  metadata_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_travel_states_session
ON travel_states (session_id, status);

CREATE TABLE IF NOT EXISTS rest_states (
  rest_state_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  rest_kind_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'interrupted')),
  metadata_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_rest_states_session
ON rest_states (session_id, status);
