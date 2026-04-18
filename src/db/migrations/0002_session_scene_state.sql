CREATE TABLE IF NOT EXISTS session_scene_state (
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  scene_state_json TEXT NOT NULL
);
