import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  unique,
  uniqueIndex
} from 'drizzle-orm/sqlite-core';
import { sessions } from './campaigns.schema';

// The audit context's tables: the event log, the turns and the turn explanations.

// `session_id` names a session without a foreign key, and `visibility` has no CHECK: the event
// log takes whatever its callers append, so its adapter checks every row it reads.
export const eventLog = sqliteTable(
  'event_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sessionId: text('session_id').notNull(),
    kind: text('kind').notNull(),
    payloadJson: text('payload_json').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    visibility: text('visibility').notNull().default('public'),
    turnId: text('turn_id'),
    policyVersionId: integer('policy_version_id')
  },
  (table) => [index('idx_event_log_session_turn').on(table.sessionId, table.turnId)]
);

export const turns = sqliteTable(
  'turns',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    policyVersionId: integer('policy_version_id').notNull(),
    status: text('status').notNull(),
    playerInputEventId: integer('player_input_event_id'),
    gmResponseEventId: integer('gm_response_event_id'),
    startedAt: text('started_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    completedAt: text('completed_at')
  },
  (table) => [
    // drizzle-kit pull drops an unnamed table-level UNIQUE, so it is declared by hand.
    unique().on(table.sessionId, table.sequence),
    check('turns_status_check', sql`status IN ('in_progress', 'completed', 'failed')`),
    index('idx_turns_session_sequence').on(table.sessionId, sql`sequence DESC`)
  ]
);

export const turnExplanations = sqliteTable(
  'turn_explanations',
  {
    explanationRef: text('explanation_ref').primaryKey(),
    eventLogId: integer('event_log_id')
      .notNull()
      .references(() => eventLog.id, { onDelete: 'cascade' }),
    turnId: text('turn_id')
      .notNull()
      .references(() => turns.id, { onDelete: 'cascade' }),
    policyVersionId: integer('policy_version_id').notNull(),
    visibility: text('visibility').notNull(),
    decisionKind: text('decision_kind').notNull(),
    summary: text('summary').notNull(),
    outcomeEventId: integer('outcome_event_id').references(() => eventLog.id, {
      onDelete: 'set null'
    }),
    createdAt: text('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    stateIdsJson: text('state_ids_json').notNull().default('[]')
  },
  (table) => [
    check(
      'turn_explanations_visibility_check',
      sql`visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')`
    ),
    index('idx_turn_explanations_turn').on(table.turnId, sql`created_at DESC`),
    index('idx_turn_explanations_visibility').on(table.visibility, sql`created_at DESC`),
    uniqueIndex('idx_turn_explanations_one_per_event').on(table.eventLogId)
  ]
);
