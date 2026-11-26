-- Baseline schema. Databases created before this baseline carry an older migration history and
-- cannot be upgraded; `runMigrations` refuses them and asks for the database to be recreated.

-- Campaigns, sessions, and policy versions

CREATE TABLE campaigns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  play_mode TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  system_module_id TEXT NOT NULL DEFAULT 'example-fantasy',
  system_module_version TEXT NOT NULL DEFAULT '0.2.0',
  locale TEXT NOT NULL DEFAULT 'en',
  active_policy_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE campaign_policy_versions (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('draft', 'active', 'superseded')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  activated_at TEXT,
  PRIMARY KEY (campaign_id, version)
);

CREATE INDEX idx_campaign_policy_versions_campaign
ON campaign_policy_versions (campaign_id, version DESC);

CREATE UNIQUE INDEX idx_campaign_policy_versions_one_active
ON campaign_policy_versions (campaign_id)
WHERE status = 'active';

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  title TEXT NOT NULL,
  recap TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_at TEXT
);

CREATE UNIQUE INDEX idx_sessions_one_open_per_campaign
ON sessions (campaign_id)
WHERE status = 'open';

CREATE TABLE session_scene_state (
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  scene_state_json TEXT NOT NULL
);

CREATE TABLE canon_entries (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE checkpoints (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Turns, event log, and audit explanations

CREATE TABLE event_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  visibility TEXT NOT NULL DEFAULT 'public',
  turn_id TEXT,
  policy_version_id INTEGER
);

CREATE INDEX idx_event_log_session_turn
ON event_log (session_id, turn_id);

CREATE TABLE turns (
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

CREATE INDEX idx_turns_session_sequence
ON turns (session_id, sequence DESC);

CREATE TABLE turn_explanations (
  explanation_ref TEXT PRIMARY KEY,
  event_log_id INTEGER NOT NULL REFERENCES event_log(id) ON DELETE CASCADE,
  turn_id TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
  policy_version_id INTEGER NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')),
  decision_kind TEXT NOT NULL,
  summary TEXT NOT NULL,
  outcome_event_id INTEGER REFERENCES event_log(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  state_ids_json TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX idx_turn_explanations_turn
ON turn_explanations (turn_id, created_at DESC);

CREATE INDEX idx_turn_explanations_visibility
ON turn_explanations (visibility, created_at DESC);

CREATE UNIQUE INDEX idx_turn_explanations_one_per_event
ON turn_explanations (event_log_id);

CREATE TABLE pending_narrative_influences (
  explanation_ref TEXT PRIMARY KEY,
  turn_id TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
  policy_version_id INTEGER NOT NULL,
  state_ids_json TEXT NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')),
  decision_kind TEXT NOT NULL CHECK (decision_kind = 'narrative_influence'),
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_pending_narrative_influences_turn
ON pending_narrative_influences (turn_id, created_at ASC, explanation_ref ASC);

-- Characters

CREATE TABLE characters (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  name TEXT NOT NULL,
  level INTEGER NOT NULL,
  hp_current INTEGER NOT NULL,
  hp_max INTEGER NOT NULL
);

CREATE TABLE runtime_characters (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  system_module_id TEXT NOT NULL,
  system_module_version TEXT NOT NULL,
  kind TEXT NOT NULL,
  sheet_version INTEGER NOT NULL,
  source_library_id TEXT,
  module_sheet_json TEXT NOT NULL,
  derived_cache_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX runtime_characters_campaign_id_idx
  ON runtime_characters(campaign_id);

CREATE TABLE character_derived_state_documents (
  character_id TEXT PRIMARY KEY REFERENCES runtime_characters(id) ON DELETE CASCADE,
  advancement_state_json TEXT NOT NULL,
  derived_output_document_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE character_resource_states (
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

CREATE INDEX idx_character_resource_states_character
ON character_resource_states (character_id);

CREATE TABLE character_effect_states (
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

CREATE INDEX idx_character_effect_states_character
ON character_effect_states (character_id, status, applied_at DESC);

CREATE UNIQUE INDEX idx_character_effect_states_active_slot
ON character_effect_states (character_id, exclusive_slot_key)
WHERE status = 'active' AND exclusive_slot_key IS NOT NULL;

-- Runtime subjects: resources, effects, owned collections, and encounter entities

CREATE TABLE runtime_subject_resource_states (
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

CREATE INDEX idx_runtime_subject_resource_states_subject
ON runtime_subject_resource_states (subject_kind, subject_id, resource_id);

CREATE TABLE runtime_subject_effect_states (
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

CREATE INDEX idx_runtime_subject_effect_states_subject
ON runtime_subject_effect_states (subject_kind, subject_id, status, applied_at DESC);

CREATE UNIQUE INDEX idx_runtime_subject_effect_states_active_slot
ON runtime_subject_effect_states (subject_kind, subject_id, exclusive_slot_key)
WHERE status = 'active' AND exclusive_slot_key IS NOT NULL;

CREATE TABLE owned_item_instances (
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

CREATE INDEX idx_owned_item_instances_owner
ON owned_item_instances (owner_kind, owner_id, created_at, id);

CREATE TABLE prepared_power_states (
  owner_kind TEXT NOT NULL CHECK (owner_kind IN ('character', 'encounter_entity')),
  owner_id TEXT NOT NULL,
  power_ref_kind TEXT NOT NULL,
  power_ref_id TEXT NOT NULL,
  prepared_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (owner_kind, owner_id, power_ref_kind, power_ref_id)
);

CREATE INDEX idx_prepared_power_states_owner
ON prepared_power_states (owner_kind, owner_id, prepared_at, power_ref_kind, power_ref_id);

CREATE TABLE instantiated_encounter_entities (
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

CREATE INDEX idx_instantiated_encounter_entities_encounter
ON instantiated_encounter_entities (encounter_id, status, created_at, id);

CREATE INDEX idx_instantiated_encounter_entities_blueprint
ON instantiated_encounter_entities (blueprint_ref_kind, blueprint_ref_id);

-- Progression and cadence: combat, travel, and rest

CREATE TABLE progression_records (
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

CREATE INDEX idx_progression_records_session_sequence
ON progression_records (session_id, sequence ASC);

CREATE TABLE session_cadence_state (
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  active_encounter_id TEXT,
  active_travel_state_id TEXT,
  active_rest_state_id TEXT,
  last_progression_sequence INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE progression_elapsed_state (
  scope_type TEXT NOT NULL CHECK (scope_type IN ('session', 'encounter', 'combatant', 'character')),
  scope_id TEXT NOT NULL,
  unit TEXT NOT NULL,
  total_amount INTEGER NOT NULL CHECK (typeof(total_amount) = 'integer' AND total_amount >= 0),
  PRIMARY KEY (scope_type, scope_id, unit)
);

CREATE TABLE progression_counter_state (
  scope_type TEXT NOT NULL CHECK (scope_type IN ('session', 'encounter', 'combatant', 'character')),
  scope_id TEXT NOT NULL,
  counter_key TEXT NOT NULL,
  value INTEGER NOT NULL CHECK (typeof(value) = 'integer' AND value >= 0),
  PRIMARY KEY (scope_type, scope_id, counter_key)
);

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

CREATE INDEX idx_encounter_states_session
ON encounter_states (session_id, status);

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

CREATE INDEX idx_encounter_combatant_states_character
ON encounter_combatant_states (character_id);

CREATE INDEX idx_encounter_combatant_states_subject
ON encounter_combatant_states (subject_kind, subject_id);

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

CREATE TABLE travel_states (
  travel_state_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  pace_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'ended')),
  metadata_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX idx_travel_states_session
ON travel_states (session_id, status);

CREATE TABLE rest_states (
  rest_state_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  rest_kind_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'interrupted')),
  metadata_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX idx_rest_states_session
ON rest_states (session_id, status);

-- Narrative state

CREATE TABLE campaign_narrative_refs (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  ref_kind TEXT NOT NULL CHECK (ref_kind IN ('npc', 'location')),
  ref_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'retired')),
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (campaign_id, ref_kind, ref_id)
);

CREATE TABLE relationship_states (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  source_ref_kind TEXT NOT NULL,
  source_ref_id TEXT NOT NULL,
  target_ref_kind TEXT NOT NULL,
  target_ref_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')),
  promotion TEXT NOT NULL CHECK (promotion IN ('none', 'gm_context', 'mechanical_candidate')),
  status TEXT NOT NULL CHECK (status IN ('active', 'retired', 'superseded')),
  strength_value INTEGER,
  rank_key TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (campaign_id, kind, source_ref_kind, source_ref_id, target_ref_kind, target_ref_id)
);

CREATE INDEX idx_relationship_states_campaign
ON relationship_states (campaign_id, updated_at DESC, id DESC);

CREATE TABLE narrative_consequences (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  subject_ref_kind TEXT,
  subject_ref_id TEXT,
  target_ref_kind TEXT,
  target_ref_id TEXT,
  scope TEXT NOT NULL CHECK (scope IN ('scene', 'session', 'campaign')),
  summary TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')),
  promotion TEXT NOT NULL CHECK (promotion IN ('none', 'gm_context', 'mechanical_candidate')),
  status TEXT NOT NULL CHECK (status IN ('active', 'resolved', 'superseded', 'retired')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (subject_ref_kind IS NULL AND subject_ref_id IS NULL)
    OR (subject_ref_kind IS NOT NULL AND subject_ref_id IS NOT NULL)
  ),
  CHECK (
    (target_ref_kind IS NULL AND target_ref_id IS NULL)
    OR (target_ref_kind IS NOT NULL AND target_ref_id IS NOT NULL)
  )
);

CREATE INDEX idx_narrative_consequences_campaign
ON narrative_consequences (campaign_id, updated_at DESC, id DESC);

CREATE TABLE narrative_threads (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  subject_ref_kind TEXT,
  subject_ref_id TEXT,
  target_ref_kind TEXT,
  target_ref_id TEXT,
  summary TEXT NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')),
  promotion TEXT NOT NULL CHECK (promotion IN ('none', 'gm_context', 'mechanical_candidate')),
  status TEXT NOT NULL CHECK (status IN ('open', 'advanced', 'resolved', 'closed', 'superseded')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (subject_ref_kind IS NULL AND subject_ref_id IS NULL)
    OR (subject_ref_kind IS NOT NULL AND subject_ref_id IS NOT NULL)
  ),
  CHECK (
    (target_ref_kind IS NULL AND target_ref_id IS NULL)
    OR (target_ref_kind IS NOT NULL AND target_ref_id IS NOT NULL)
  )
);

CREATE INDEX idx_narrative_threads_campaign
ON narrative_threads (campaign_id, updated_at DESC, id DESC);

-- Rules and compendium index, rebuilt from the active module pack

CREATE TABLE rules_sections (
  pack_id TEXT NOT NULL,
  section_id TEXT NOT NULL,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  summary TEXT,
  section_type TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  linked_rules_json TEXT NOT NULL DEFAULT '[]',
  relationships_json TEXT NOT NULL DEFAULT '[]',
  source_json TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (pack_id, section_id)
);

CREATE VIRTUAL TABLE rules_sections_fts
USING fts5(pack_id UNINDEXED, section_id UNINDEXED, title, summary, text);

CREATE TABLE compendium_records (
  pack_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  record_id TEXT NOT NULL,
  name TEXT NOT NULL,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  summary TEXT NOT NULL,
  text TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  facets_json TEXT NOT NULL DEFAULT '[]',
  linked_rules_json TEXT NOT NULL DEFAULT '[]',
  relationships_json TEXT NOT NULL DEFAULT '[]',
  source_json TEXT NOT NULL DEFAULT '[]',
  data_json TEXT NOT NULL,
  PRIMARY KEY (pack_id, kind, record_id)
);

CREATE INDEX idx_compendium_records_name
ON compendium_records (pack_id, kind, name COLLATE NOCASE);

CREATE TABLE compendium_facets (
  pack_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  record_id TEXT NOT NULL,
  facet_key TEXT NOT NULL,
  facet_type TEXT NOT NULL,
  string_value TEXT,
  number_value REAL,
  boolean_value INTEGER,
  FOREIGN KEY (pack_id, kind, record_id)
    REFERENCES compendium_records (pack_id, kind, record_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_compendium_facets_string
ON compendium_facets (pack_id, kind, facet_key, string_value);

CREATE INDEX idx_compendium_facets_number
ON compendium_facets (pack_id, kind, facet_key, number_value);

CREATE INDEX idx_compendium_facets_boolean
ON compendium_facets (pack_id, kind, facet_key, boolean_value);

CREATE TABLE compendium_relationships (
  pack_id TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  source_id TEXT NOT NULL,
  relationship_kind TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  qualifiers_json TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX idx_compendium_relationships_source
ON compendium_relationships (pack_id, source_kind, source_id, relationship_kind);

CREATE INDEX idx_compendium_relationships_target
ON compendium_relationships (pack_id, target_kind, target_id, relationship_kind);

CREATE TABLE play_bundle_recipes (
  pack_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  seed_kinds_json TEXT NOT NULL,
  include_direct_linked_rules INTEGER NOT NULL,
  relationship_kinds_json TEXT NOT NULL,
  allow_followup_hop INTEGER NOT NULL,
  max_records INTEGER NOT NULL,
  max_rules_sections INTEGER NOT NULL,
  max_relationships INTEGER NOT NULL,
  PRIMARY KEY (pack_id, recipe_id)
);

CREATE VIRTUAL TABLE compendium_records_fts
USING fts5(
  pack_id UNINDEXED,
  kind UNINDEXED,
  record_id UNINDEXED,
  name,
  aliases,
  summary,
  text
);
