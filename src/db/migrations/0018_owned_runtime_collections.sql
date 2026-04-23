CREATE TABLE IF NOT EXISTS owned_item_instances (
  id TEXT PRIMARY KEY,
  owner_kind TEXT NOT NULL CHECK (owner_kind IN ('character', 'encounter_entity')),
  owner_id TEXT NOT NULL,
  item_ref_kind TEXT NOT NULL,
  item_ref_id TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (typeof(quantity) = 'integer' AND quantity >= 1),
  location TEXT NOT NULL CHECK (location IN ('carried', 'equipped', 'assigned')),
  assignment_key TEXT,
  module_state_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_owned_item_instances_owner
ON owned_item_instances (owner_kind, owner_id, created_at, id);

CREATE TABLE IF NOT EXISTS prepared_power_states (
  owner_kind TEXT NOT NULL CHECK (owner_kind IN ('character', 'encounter_entity')),
  owner_id TEXT NOT NULL,
  power_ref_kind TEXT NOT NULL,
  power_ref_id TEXT NOT NULL,
  prepared_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (owner_kind, owner_id, power_ref_kind, power_ref_id)
);

CREATE INDEX IF NOT EXISTS idx_prepared_power_states_owner
ON prepared_power_states (owner_kind, owner_id, prepared_at, power_ref_kind, power_ref_id);
