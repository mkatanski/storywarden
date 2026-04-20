ALTER TABLE turn_explanations
ADD COLUMN state_ids_json TEXT NOT NULL DEFAULT '[]';
