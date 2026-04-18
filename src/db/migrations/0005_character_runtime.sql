CREATE TABLE IF NOT EXISTS runtime_characters (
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

CREATE INDEX IF NOT EXISTS runtime_characters_campaign_id_idx
  ON runtime_characters(campaign_id);
