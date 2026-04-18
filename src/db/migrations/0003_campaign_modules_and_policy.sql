ALTER TABLE campaigns ADD COLUMN system_module_id TEXT NOT NULL DEFAULT 'example-fantasy';
ALTER TABLE campaigns ADD COLUMN system_module_version TEXT NOT NULL DEFAULT '0.2.0';
ALTER TABLE campaigns ADD COLUMN locale TEXT NOT NULL DEFAULT 'en';
ALTER TABLE campaigns ADD COLUMN active_policy_version INTEGER NOT NULL DEFAULT 1;
