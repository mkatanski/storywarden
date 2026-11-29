PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_relationship_states` (
	`id` text PRIMARY KEY,
	`campaign_id` text NOT NULL,
	`kind` text NOT NULL,
	`source_ref_kind` text NOT NULL,
	`source_ref_id` text NOT NULL,
	`target_ref_kind` text NOT NULL,
	`target_ref_id` text NOT NULL,
	`summary` text NOT NULL,
	`visibility` text NOT NULL,
	`promotion` text NOT NULL,
	`status` text NOT NULL,
	`strength_value` integer,
	`rank_key` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT `fk_relationship_states_campaign_id_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON DELETE CASCADE,
	CONSTRAINT "relationship_states_visibility_check" CHECK(visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')),
	CONSTRAINT "relationship_states_promotion_check" CHECK(promotion IN ('none', 'gm_context', 'mechanical_candidate')),
	CONSTRAINT "relationship_states_status_check" CHECK(status IN ('active', 'retired', 'superseded'))
);
--> statement-breakpoint
INSERT INTO `__new_relationship_states`(`id`, `campaign_id`, `kind`, `source_ref_kind`, `source_ref_id`, `target_ref_kind`, `target_ref_id`, `summary`, `visibility`, `promotion`, `status`, `strength_value`, `rank_key`, `created_at`, `updated_at`) SELECT `id`, `campaign_id`, `kind`, `source_ref_kind`, `source_ref_id`, `target_ref_kind`, `target_ref_id`, `summary`, `visibility`, `promotion`, `status`, `strength_value`, `rank_key`, `created_at`, `updated_at` FROM `relationship_states`;--> statement-breakpoint
DROP TABLE `relationship_states`;--> statement-breakpoint
ALTER TABLE `__new_relationship_states` RENAME TO `relationship_states`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `idx_relationship_states_one_active_per_key` ON `relationship_states` (`campaign_id`,`kind`,`source_ref_kind`,`source_ref_id`,`target_ref_kind`,`target_ref_id`) WHERE status = 'active';--> statement-breakpoint
CREATE INDEX `idx_relationship_states_campaign` ON `relationship_states` (`campaign_id`,updated_at DESC,id DESC);