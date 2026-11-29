import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex
} from 'drizzle-orm/sqlite-core';

// The campaigns context's tables: campaigns, their policy versions, sessions and their scene,
// canon and checkpoints.

export const campaigns = sqliteTable('campaigns', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  playMode: text('play_mode').notNull(),
  createdAt: text('created_at')
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`),
  systemModuleId: text('system_module_id').notNull(),
  systemModuleVersion: text('system_module_version').notNull(),
  locale: text('locale').notNull().default('en'),
  activePolicyVersion: integer('active_policy_version').notNull().default(1)
});

export const campaignPolicyVersions = sqliteTable(
  'campaign_policy_versions',
  {
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    status: text('status').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    activatedAt: text('activated_at')
  },
  (table) => [
    primaryKey({ columns: [table.campaignId, table.version] }),
    check(
      'campaign_policy_versions_status_check',
      sql`status IN ('draft', 'active', 'superseded')`
    ),
    index('idx_campaign_policy_versions_campaign').on(table.campaignId, sql`version DESC`),
    uniqueIndex('idx_campaign_policy_versions_one_active')
      .on(table.campaignId)
      .where(sql`status = 'active'`)
  ]
);

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id),
    title: text('title').notNull(),
    recap: text('recap').notNull().default(''),
    createdAt: text('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    status: text('status').notNull().default('open'),
    closedAt: text('closed_at')
  },
  (table) => [
    check('sessions_status_check', sql`status IN ('open', 'closed')`),
    uniqueIndex('idx_sessions_one_open_per_campaign')
      .on(table.campaignId)
      .where(sql`status = 'open'`)
  ]
);

export const sessionSceneState = sqliteTable('session_scene_state', {
  sessionId: text('session_id')
    .primaryKey()
    .references(() => sessions.id, { onDelete: 'cascade' }),
  sceneStateJson: text('scene_state_json').notNull()
});

export const canonEntries = sqliteTable('canon_entries', {
  id: text('id').primaryKey(),
  campaignId: text('campaign_id')
    .notNull()
    .references(() => campaigns.id),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  createdAt: text('created_at')
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`)
});

// A checkpoint names the session it was saved in and that session's campaign, so a load reads only
// the active campaign's checkpoints.
export const checkpoints = sqliteTable('checkpoints', {
  id: text('id').primaryKey(),
  campaignId: text('campaign_id')
    .notNull()
    .references(() => campaigns.id),
  sessionId: text('session_id')
    .notNull()
    .references(() => sessions.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  snapshotJson: text('snapshot_json').notNull(),
  createdAt: text('created_at')
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`)
});
