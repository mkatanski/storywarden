ALTER TABLE rules_sections ADD COLUMN summary TEXT;

ALTER TABLE rules_sections ADD COLUMN section_type TEXT;

ALTER TABLE rules_sections ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';

ALTER TABLE rules_sections ADD COLUMN linked_rules_json TEXT NOT NULL DEFAULT '[]';

ALTER TABLE rules_sections ADD COLUMN relationships_json TEXT NOT NULL DEFAULT '[]';

ALTER TABLE rules_sections ADD COLUMN source_json TEXT NOT NULL DEFAULT '[]';

DROP TABLE IF EXISTS rules_sections_fts;

CREATE VIRTUAL TABLE IF NOT EXISTS rules_sections_fts
USING fts5(pack_id UNINDEXED, section_id UNINDEXED, title, summary, text);

INSERT INTO rules_sections_fts (pack_id, section_id, title, summary, text)
SELECT pack_id, section_id, title, COALESCE(summary, ''), text
FROM rules_sections;

CREATE TABLE IF NOT EXISTS compendium_records (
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

CREATE INDEX IF NOT EXISTS idx_compendium_records_name
ON compendium_records (pack_id, kind, name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS compendium_facets (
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

CREATE INDEX IF NOT EXISTS idx_compendium_facets_string
ON compendium_facets (pack_id, kind, facet_key, string_value);

CREATE INDEX IF NOT EXISTS idx_compendium_facets_number
ON compendium_facets (pack_id, kind, facet_key, number_value);

CREATE INDEX IF NOT EXISTS idx_compendium_facets_boolean
ON compendium_facets (pack_id, kind, facet_key, boolean_value);

CREATE TABLE IF NOT EXISTS compendium_relationships (
  pack_id TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  source_id TEXT NOT NULL,
  relationship_kind TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  qualifiers_json TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_compendium_relationships_source
ON compendium_relationships (pack_id, source_kind, source_id, relationship_kind);

CREATE INDEX IF NOT EXISTS idx_compendium_relationships_target
ON compendium_relationships (pack_id, target_kind, target_id, relationship_kind);

CREATE TABLE IF NOT EXISTS play_bundle_recipes (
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

CREATE VIRTUAL TABLE IF NOT EXISTS compendium_records_fts
USING fts5(
  pack_id UNINDEXED,
  kind UNINDEXED,
  record_id UNINDEXED,
  name,
  aliases,
  summary,
  text
);
