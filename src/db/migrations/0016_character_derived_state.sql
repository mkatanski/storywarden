CREATE TABLE IF NOT EXISTS character_derived_state_documents (
  character_id TEXT PRIMARY KEY REFERENCES runtime_characters(id) ON DELETE CASCADE,
  advancement_state_json TEXT NOT NULL,
  derived_output_document_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
