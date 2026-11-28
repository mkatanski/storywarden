import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  type AnySQLiteColumn
} from 'drizzle-orm/sqlite-core';
import { turns } from './audit.schema';
import { sessions } from './campaigns.schema';

// The combat context's tables: progression records, each session's combat state
// (`session_cadence_state`), elapsed time and counters, and the encounters, travel and rests of
// each session.
//
// Two foreign keys are `DEFERRABLE INITIALLY DEFERRED` in the database, because an encounter and its
// first combatant are inserted in one transaction and each references the other. Drizzle cannot
// express `DEFERRABLE`, so they are declared here without it; the baseline migration
// (`migrations/*_baseline/migration.sql`) creates them, and a migration that rebuilds either table
// has to be written by hand to keep the clause.

const SCOPE_TYPES = sql`IN ('session', 'encounter', 'combatant', 'character')`;

export const progressionRecords = sqliteTable(
  'progression_records',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    scopeType: text('scope_type').notNull(),
    scopeId: text('scope_id').notNull(),
    kind: text('kind').notNull(),
    payloadJson: text('payload_json').notNull(),
    originTurnId: text('origin_turn_id')
      .notNull()
      .references(() => turns.id, { onDelete: 'cascade' }),
    originPolicyVersionId: integer('origin_policy_version_id').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    // drizzle-kit pull drops an unnamed table-level UNIQUE, so it is declared by hand.
    unique().on(table.sessionId, table.sequence),
    check('progression_records_scope_type_check', sql`scope_type ${SCOPE_TYPES}`),
    index('idx_progression_records_session_sequence').on(table.sessionId, sql`sequence ASC`)
  ]
);

export const sessionCadenceState = sqliteTable('session_cadence_state', {
  sessionId: text('session_id')
    .primaryKey()
    .references(() => sessions.id, { onDelete: 'cascade' }),
  activeEncounterId: text('active_encounter_id'),
  activeTravelStateId: text('active_travel_state_id'),
  activeRestStateId: text('active_rest_state_id'),
  lastProgressionSequence: integer('last_progression_sequence').notNull().default(0)
});

export const progressionElapsedState = sqliteTable(
  'progression_elapsed_state',
  {
    scopeType: text('scope_type').notNull(),
    scopeId: text('scope_id').notNull(),
    unit: text('unit').notNull(),
    totalAmount: integer('total_amount').notNull()
  },
  (table) => [
    primaryKey({ columns: [table.scopeType, table.scopeId, table.unit] }),
    check('progression_elapsed_state_scope_type_check', sql`scope_type ${SCOPE_TYPES}`),
    check(
      'progression_elapsed_state_total_amount_check',
      sql`typeof(total_amount) = 'integer' AND total_amount >= 0`
    )
  ]
);

export const progressionCounterState = sqliteTable(
  'progression_counter_state',
  {
    scopeType: text('scope_type').notNull(),
    scopeId: text('scope_id').notNull(),
    counterKey: text('counter_key').notNull(),
    value: integer('value').notNull()
  },
  (table) => [
    primaryKey({ columns: [table.scopeType, table.scopeId, table.counterKey] }),
    check('progression_counter_state_scope_type_check', sql`scope_type ${SCOPE_TYPES}`),
    check('progression_counter_state_value_check', sql`typeof(value) = 'integer' AND value >= 0`)
  ]
);

export const encounterStates = sqliteTable(
  'encounter_states',
  {
    encounterId: text('encounter_id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    status: text('status').notNull(),
    activeCombatantId: text('active_combatant_id'),
    activeTurnNumber: integer('active_turn_number').notNull().default(0),
    initiativeOrderVersion: integer('initiative_order_version')
  },
  (table) => [
    // DEFERRABLE INITIALLY DEFERRED in the database; see the note at the top of this file.
    foreignKey({
      columns: [table.encounterId, table.activeCombatantId],
      foreignColumns: [encounterCombatantStates.encounterId, encounterCombatantStates.combatantId]
    }),
    check('encounter_states_status_check', sql`status IN ('active', 'ended')`),
    check(
      'encounter_states_active_turn_number_check',
      sql`typeof(active_turn_number) = 'integer' AND active_turn_number >= 0`
    ),
    check(
      'encounter_states_initiative_order_version_check',
      sql`initiative_order_version IS NULL OR (typeof(initiative_order_version) = 'integer' AND initiative_order_version >= 0)`
    ),
    index('idx_encounter_states_session').on(table.sessionId, table.status)
  ]
);

export const encounterCombatantStates = sqliteTable(
  'encounter_combatant_states',
  {
    encounterId: text('encounter_id')
      .notNull()
      // The two encounter tables reference each other, so this side names its type.
      .references((): AnySQLiteColumn => encounterStates.encounterId, { onDelete: 'cascade' }),
    combatantId: text('combatant_id').notNull(),
    subjectKind: text('subject_kind').notNull(),
    subjectId: text('subject_id').notNull(),
    displayName: text('display_name').notNull(),
    sideKey: text('side_key'),
    participationStatus: text('participation_status').notNull(),
    initiativeRank: integer('initiative_rank'),
    initiativeScore: integer('initiative_score'),
    tieBreaker: integer('tie_breaker')
  },
  (table) => [
    primaryKey({ columns: [table.encounterId, table.combatantId] }),
    check(
      'encounter_combatant_states_subject_kind_check',
      sql`subject_kind IN ('character', 'encounter_entity')`
    ),
    check(
      'encounter_combatant_states_participation_status_check',
      sql`participation_status IN ('active', 'removed', 'defeated')`
    ),
    check(
      'encounter_combatant_states_initiative_rank_check',
      sql`initiative_rank IS NULL OR (typeof(initiative_rank) = 'integer' AND initiative_rank >= 1)`
    ),
    index('idx_encounter_combatant_states_subject').on(table.subjectKind, table.subjectId)
  ]
);

export const combatantSlotStates = sqliteTable(
  'combatant_slot_states',
  {
    encounterId: text('encounter_id')
      .notNull()
      .references(() => encounterStates.encounterId, { onDelete: 'cascade' }),
    combatantId: text('combatant_id').notNull(),
    slotKey: text('slot_key').notNull(),
    state: text('state').notNull()
  },
  (table) => [
    primaryKey({ columns: [table.encounterId, table.combatantId, table.slotKey] }),
    // DEFERRABLE INITIALLY DEFERRED in the database; see the note at the top of this file.
    foreignKey({
      columns: [table.encounterId, table.combatantId],
      foreignColumns: [encounterCombatantStates.encounterId, encounterCombatantStates.combatantId]
    }).onDelete('cascade'),
    check('combatant_slot_states_state_check', sql`state IN ('open', 'consumed', 'unavailable')`)
  ]
);

export const travelStates = sqliteTable(
  'travel_states',
  {
    travelStateId: text('travel_state_id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    paceId: text('pace_id').notNull(),
    status: text('status').notNull(),
    metadataJson: text('metadata_json').notNull().default('{}')
  },
  (table) => [
    check('travel_states_status_check', sql`status IN ('active', 'ended')`),
    index('idx_travel_states_session').on(table.sessionId, table.status)
  ]
);

export const restStates = sqliteTable(
  'rest_states',
  {
    restStateId: text('rest_state_id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    restKindId: text('rest_kind_id').notNull(),
    status: text('status').notNull(),
    metadataJson: text('metadata_json').notNull().default('{}')
  },
  (table) => [
    check('rest_states_status_check', sql`status IN ('in_progress', 'completed', 'interrupted')`),
    index('idx_rest_states_session').on(table.sessionId, table.status)
  ]
);
