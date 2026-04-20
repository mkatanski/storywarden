CREATE TABLE IF NOT EXISTS campaign_narrative_refs (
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

CREATE TABLE IF NOT EXISTS relationship_states (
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

CREATE INDEX IF NOT EXISTS idx_relationship_states_campaign
ON relationship_states (campaign_id, updated_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS narrative_consequences (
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

CREATE INDEX IF NOT EXISTS idx_narrative_consequences_campaign
ON narrative_consequences (campaign_id, updated_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS narrative_threads (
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

CREATE INDEX IF NOT EXISTS idx_narrative_threads_campaign
ON narrative_threads (campaign_id, updated_at DESC, id DESC);
