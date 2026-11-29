-- An encounter entity references its encounter, which decides the session it belongs to: from now
-- on an entity is brought only into an encounter the session started. SQLite cannot add a foreign
-- key to a table, so the table is rebuilt, as drizzle-kit rebuilds one. An entity whose encounter
-- was never started belongs to no session, nothing could reach it safely, and the rebuild drops
-- it, with the resources and effects of its runtime state, as removing an entity discards them.
-- The runner turns foreign keys off around the migrations, so the pragmas here only mirror
-- drizzle-kit's rebuild.
DELETE FROM `runtime_subject_resource_states`
WHERE `subject_kind` = 'encounter_entity'
	AND `subject_id` IN (
		SELECT `id` FROM `instantiated_encounter_entities`
		WHERE `encounter_id` NOT IN (SELECT `encounter_id` FROM `encounter_states`)
	);--> statement-breakpoint
DELETE FROM `runtime_subject_effect_states`
WHERE `subject_kind` = 'encounter_entity'
	AND `subject_id` IN (
		SELECT `id` FROM `instantiated_encounter_entities`
		WHERE `encounter_id` NOT IN (SELECT `encounter_id` FROM `encounter_states`)
	);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_instantiated_encounter_entities` (
	`id` text PRIMARY KEY,
	`encounter_id` text NOT NULL,
	`blueprint_ref_kind` text NOT NULL,
	`blueprint_ref_id` text NOT NULL,
	`display_name` text NOT NULL,
	`summary_json` text DEFAULT '[]' NOT NULL,
	`side_key` text,
	`module_state_json` text DEFAULT '{}' NOT NULL,
	`status` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT `fk_instantiated_encounter_entities_encounter_id_encounter_states_encounter_id_fk` FOREIGN KEY (`encounter_id`) REFERENCES `encounter_states`(`encounter_id`) ON DELETE CASCADE,
	CONSTRAINT "instantiated_encounter_entities_status_check" CHECK(status IN ('active', 'removed'))
);
--> statement-breakpoint
INSERT INTO `__new_instantiated_encounter_entities`(`id`, `encounter_id`, `blueprint_ref_kind`, `blueprint_ref_id`, `display_name`, `summary_json`, `side_key`, `module_state_json`, `status`, `created_at`, `updated_at`)
SELECT `id`, `encounter_id`, `blueprint_ref_kind`, `blueprint_ref_id`, `display_name`, `summary_json`, `side_key`, `module_state_json`, `status`, `created_at`, `updated_at`
FROM `instantiated_encounter_entities`
WHERE `encounter_id` IN (SELECT `encounter_id` FROM `encounter_states`);--> statement-breakpoint
DROP TABLE `instantiated_encounter_entities`;--> statement-breakpoint
ALTER TABLE `__new_instantiated_encounter_entities` RENAME TO `instantiated_encounter_entities`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `idx_instantiated_encounter_entities_encounter` ON `instantiated_encounter_entities` (`encounter_id`,`status`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `idx_instantiated_encounter_entities_blueprint` ON `instantiated_encounter_entities` (`blueprint_ref_kind`,`blueprint_ref_id`);
