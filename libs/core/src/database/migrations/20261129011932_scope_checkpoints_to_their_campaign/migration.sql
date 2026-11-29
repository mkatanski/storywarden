-- A checkpoint names the session it was saved in and that session's campaign. SQLite cannot add a
-- NOT NULL column that references another table, so the table is rebuilt, as drizzle-kit rebuilds
-- one. Each checkpoint takes its session from the `checkpoint_saved` entry its save logged, the
-- oldest if there are several; a checkpoint without one, or whose session is gone, belongs to no
-- campaign that could load it safely, and the rebuild drops it. The runner turns foreign keys off
-- around the migrations, so the pragmas here only mirror drizzle-kit's rebuild.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_checkpoints` (
	`id` text PRIMARY KEY,
	`campaign_id` text NOT NULL,
	`session_id` text NOT NULL,
	`label` text NOT NULL,
	`snapshot_json` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT `fk_checkpoints_campaign_id_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`),
	CONSTRAINT `fk_checkpoints_session_id_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO `__new_checkpoints`(`id`, `campaign_id`, `session_id`, `label`, `snapshot_json`, `created_at`)
SELECT `checkpoints`.`id`, `sessions`.`campaign_id`, `sessions`.`id`, `checkpoints`.`label`, `checkpoints`.`snapshot_json`, `checkpoints`.`created_at`
FROM `checkpoints`
JOIN `sessions` ON `sessions`.`id` = (
	SELECT `event_log`.`session_id`
	FROM `event_log`
	WHERE `event_log`.`kind` = 'checkpoint_saved'
		-- CASE keeps json_extract away from a payload that is not JSON.
		AND CASE WHEN json_valid(`event_log`.`payload_json`)
			THEN json_extract(`event_log`.`payload_json`, '$.checkpointId')
		END = `checkpoints`.`id`
	ORDER BY `event_log`.`id`
	LIMIT 1
);--> statement-breakpoint
DROP TABLE `checkpoints`;--> statement-breakpoint
ALTER TABLE `__new_checkpoints` RENAME TO `checkpoints`;--> statement-breakpoint
PRAGMA foreign_keys=ON;
