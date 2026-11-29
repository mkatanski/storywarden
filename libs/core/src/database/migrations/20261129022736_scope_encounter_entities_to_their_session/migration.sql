-- An encounter entity names the session that instantiated it. SQLite cannot add a NOT NULL column
-- that references another table, so the table is rebuilt, as drizzle-kit rebuilds one. Each
-- entity takes its session from the `encounter_entity_instantiated` entry its instantiation
-- logged, the oldest if there are several. An entity without one, or whose session is gone,
-- belongs to no session that could reach it safely: the rebuild drops it, and the resources and
-- effects of its runtime state go with it, as removing an entity discards them. The runner turns
-- foreign keys off around the migrations, so the pragmas here only mirror drizzle-kit's rebuild.
DELETE FROM `runtime_subject_resource_states`
WHERE `subject_kind` = 'encounter_entity'
	AND `subject_id` IN (
		SELECT `instantiated_encounter_entities`.`id`
		FROM `instantiated_encounter_entities`
		WHERE NOT EXISTS (
			SELECT 1
			FROM `event_log`
			JOIN `sessions` ON `sessions`.`id` = `event_log`.`session_id`
			WHERE `event_log`.`kind` = 'encounter_entity_instantiated'
				-- CASE keeps json_extract away from a payload that is not JSON.
				AND CASE WHEN json_valid(`event_log`.`payload_json`)
					THEN json_extract(`event_log`.`payload_json`, '$.entityId')
				END = `instantiated_encounter_entities`.`id`
		)
	);--> statement-breakpoint
DELETE FROM `runtime_subject_effect_states`
WHERE `subject_kind` = 'encounter_entity'
	AND `subject_id` IN (
		SELECT `instantiated_encounter_entities`.`id`
		FROM `instantiated_encounter_entities`
		WHERE NOT EXISTS (
			SELECT 1
			FROM `event_log`
			JOIN `sessions` ON `sessions`.`id` = `event_log`.`session_id`
			WHERE `event_log`.`kind` = 'encounter_entity_instantiated'
				AND CASE WHEN json_valid(`event_log`.`payload_json`)
					THEN json_extract(`event_log`.`payload_json`, '$.entityId')
				END = `instantiated_encounter_entities`.`id`
		)
	);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_instantiated_encounter_entities` (
	`id` text PRIMARY KEY,
	`session_id` text NOT NULL,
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
	CONSTRAINT `fk_instantiated_encounter_entities_session_id_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE,
	CONSTRAINT "instantiated_encounter_entities_status_check" CHECK(status IN ('active', 'removed'))
);
--> statement-breakpoint
INSERT INTO `__new_instantiated_encounter_entities`(`id`, `session_id`, `encounter_id`, `blueprint_ref_kind`, `blueprint_ref_id`, `display_name`, `summary_json`, `side_key`, `module_state_json`, `status`, `created_at`, `updated_at`)
SELECT `entities`.`id`, `sessions`.`id`, `entities`.`encounter_id`, `entities`.`blueprint_ref_kind`, `entities`.`blueprint_ref_id`, `entities`.`display_name`, `entities`.`summary_json`, `entities`.`side_key`, `entities`.`module_state_json`, `entities`.`status`, `entities`.`created_at`, `entities`.`updated_at`
FROM `instantiated_encounter_entities` AS `entities`
JOIN `sessions` ON `sessions`.`id` = (
	SELECT `event_log`.`session_id`
	FROM `event_log`
	WHERE `event_log`.`kind` = 'encounter_entity_instantiated'
		AND CASE WHEN json_valid(`event_log`.`payload_json`)
			THEN json_extract(`event_log`.`payload_json`, '$.entityId')
		END = `entities`.`id`
	ORDER BY `event_log`.`id`
	LIMIT 1
);--> statement-breakpoint
DROP TABLE `instantiated_encounter_entities`;--> statement-breakpoint
ALTER TABLE `__new_instantiated_encounter_entities` RENAME TO `instantiated_encounter_entities`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `idx_instantiated_encounter_entities_encounter` ON `instantiated_encounter_entities` (`encounter_id`,`status`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `idx_instantiated_encounter_entities_blueprint` ON `instantiated_encounter_entities` (`blueprint_ref_kind`,`blueprint_ref_id`);
