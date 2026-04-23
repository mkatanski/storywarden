PRAGMA defer_foreign_keys = ON;

ALTER TABLE combatant_slot_states RENAME TO combatant_slot_states_legacy;
ALTER TABLE encounter_combatant_states RENAME TO encounter_combatant_states_legacy;
ALTER TABLE encounter_states RENAME TO encounter_states_legacy;

CREATE TABLE encounter_states (
  encounter_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('active', 'ended')),
  active_combatant_id TEXT,
  active_turn_number INTEGER NOT NULL DEFAULT 0 CHECK (typeof(active_turn_number) = 'integer' AND active_turn_number >= 0),
  initiative_order_version INTEGER CHECK (initiative_order_version IS NULL OR (typeof(initiative_order_version) = 'integer' AND initiative_order_version >= 0)),
  FOREIGN KEY (encounter_id, active_combatant_id)
    REFERENCES encounter_combatant_states(encounter_id, combatant_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE encounter_combatant_states (
  encounter_id TEXT NOT NULL REFERENCES encounter_states(encounter_id) ON DELETE CASCADE,
  combatant_id TEXT NOT NULL,
  subject_kind TEXT NOT NULL CHECK (subject_kind IN ('character', 'encounter_entity')),
  subject_id TEXT NOT NULL,
  character_id TEXT,
  display_name TEXT NOT NULL,
  side_key TEXT,
  participation_status TEXT NOT NULL CHECK (participation_status IN ('active', 'removed', 'defeated')),
  initiative_rank INTEGER CHECK (initiative_rank IS NULL OR (typeof(initiative_rank) = 'integer' AND initiative_rank >= 1)),
  initiative_score INTEGER,
  tie_breaker INTEGER,
  PRIMARY KEY (encounter_id, combatant_id)
);

CREATE TABLE combatant_slot_states (
  encounter_id TEXT NOT NULL REFERENCES encounter_states(encounter_id) ON DELETE CASCADE,
  combatant_id TEXT NOT NULL,
  slot_key TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open', 'consumed', 'unavailable')),
  PRIMARY KEY (encounter_id, combatant_id, slot_key),
  FOREIGN KEY (encounter_id, combatant_id)
    REFERENCES encounter_combatant_states(encounter_id, combatant_id)
    ON DELETE CASCADE
    DEFERRABLE INITIALLY DEFERRED
);

INSERT INTO encounter_states (
  encounter_id,
  session_id,
  status,
  active_combatant_id,
  active_turn_number,
  initiative_order_version
)
SELECT
  encounter_id,
  session_id,
  status,
  CASE
    WHEN active_combatant_id IS NULL THEN NULL
    WHEN EXISTS (
      SELECT 1
      FROM encounter_combatant_states_legacy
      WHERE encounter_id = encounter_states_legacy.encounter_id
        AND combatant_id = encounter_states_legacy.active_combatant_id
    ) THEN active_combatant_id
    ELSE NULL
  END,
  active_turn_number,
  initiative_order_version
FROM encounter_states_legacy
;

INSERT INTO encounter_combatant_states (
  encounter_id,
  combatant_id,
  subject_kind,
  subject_id,
  character_id,
  display_name,
  side_key,
  participation_status,
  initiative_rank,
  initiative_score,
  tie_breaker
)
SELECT
  encounter_id,
  combatant_id,
  CASE
    WHEN character_id IS NOT NULL THEN 'character'
    ELSE 'encounter_entity'
  END,
  CASE
    WHEN character_id IS NOT NULL THEN character_id
    ELSE combatant_id
  END,
  character_id,
  display_name,
  side_key,
  participation_status,
  initiative_rank,
  initiative_score,
  tie_breaker
FROM encounter_combatant_states_legacy
;

INSERT INTO combatant_slot_states (
  encounter_id,
  combatant_id,
  slot_key,
  state
)
SELECT
  encounter_id,
  combatant_id,
  slot_key,
  state
FROM combatant_slot_states_legacy
WHERE EXISTS (
  SELECT 1
  FROM encounter_combatant_states_legacy
  WHERE encounter_id = combatant_slot_states_legacy.encounter_id
    AND combatant_id = combatant_slot_states_legacy.combatant_id
)
;

DROP TABLE combatant_slot_states_legacy;
DROP TABLE encounter_combatant_states_legacy;
DROP TABLE encounter_states_legacy;

CREATE INDEX idx_encounter_states_session
ON encounter_states (session_id, status);

CREATE INDEX idx_encounter_combatant_states_character
ON encounter_combatant_states (character_id);

CREATE INDEX idx_encounter_combatant_states_subject
ON encounter_combatant_states (subject_kind, subject_id);
