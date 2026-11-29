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
import { campaigns, sessions } from './campaigns.schema';

// The characters context's tables: characters and their derived state, and the runtime subjects'
// resources, effects, owned items, prepared powers and encounter entities.

const SUBJECT_KINDS = sql`IN ('character', 'encounter_entity')`;
const VISIBILITIES = sql`IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')`;

export const runtimeCharacters = sqliteTable(
  'runtime_characters',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    systemModuleId: text('system_module_id').notNull(),
    systemModuleVersion: text('system_module_version').notNull(),
    kind: text('kind').notNull(),
    sheetVersion: integer('sheet_version').notNull(),
    sourceLibraryId: text('source_library_id'),
    moduleSheetJson: text('module_sheet_json').notNull(),
    derivedCacheJson: text('derived_cache_json').notNull().default('{}'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [index('runtime_characters_campaign_id_idx').on(table.campaignId)]
);

export const characterDerivedStateDocuments = sqliteTable('character_derived_state_documents', {
  characterId: text('character_id')
    .primaryKey()
    .references(() => runtimeCharacters.id, { onDelete: 'cascade' }),
  advancementStateJson: text('advancement_state_json').notNull(),
  derivedOutputDocumentJson: text('derived_output_document_json').notNull(),
  createdAt: text('created_at')
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`)
});

export const runtimeSubjectResourceStates = sqliteTable(
  'runtime_subject_resource_states',
  {
    subjectKind: text('subject_kind').notNull(),
    subjectId: text('subject_id').notNull(),
    resourceId: text('resource_id').notNull(),
    currentValue: integer('current_value').notNull(),
    maxValue: integer('max_value').notNull(),
    visibility: text('visibility').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    primaryKey({ columns: [table.subjectKind, table.subjectId, table.resourceId] }),
    check('runtime_subject_resource_states_subject_kind_check', sql`subject_kind ${SUBJECT_KINDS}`),
    check(
      'runtime_subject_resource_states_current_value_check',
      sql`typeof(current_value) = 'integer' AND current_value >= 0`
    ),
    check(
      'runtime_subject_resource_states_max_value_check',
      sql`typeof(max_value) = 'integer' AND max_value >= 0`
    ),
    check('runtime_subject_resource_states_visibility_check', sql`visibility ${VISIBILITIES}`),
    check(
      'runtime_subject_resource_states_current_within_max_check',
      sql`current_value <= max_value`
    ),
    index('idx_runtime_subject_resource_states_subject').on(
      table.subjectKind,
      table.subjectId,
      table.resourceId
    )
  ]
);

export const runtimeSubjectEffectStates = sqliteTable(
  'runtime_subject_effect_states',
  {
    id: text('id').primaryKey(),
    subjectKind: text('subject_kind').notNull(),
    subjectId: text('subject_id').notNull(),
    effectId: text('effect_id').notNull(),
    status: text('status').notNull(),
    visibility: text('visibility').notNull(),
    exclusiveSlotKey: text('exclusive_slot_key'),
    durationJson: text('duration_json').notNull(),
    stateJson: text('state_json').notNull().default('{}'),
    appliedAt: text('applied_at').notNull(),
    endedAt: text('ended_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    check('runtime_subject_effect_states_subject_kind_check', sql`subject_kind ${SUBJECT_KINDS}`),
    check(
      'runtime_subject_effect_states_status_check',
      sql`status IN ('active', 'expired', 'removed', 'superseded')`
    ),
    check('runtime_subject_effect_states_visibility_check', sql`visibility ${VISIBILITIES}`),
    index('idx_runtime_subject_effect_states_subject').on(
      table.subjectKind,
      table.subjectId,
      table.status,
      sql`applied_at DESC`
    ),
    uniqueIndex('idx_runtime_subject_effect_states_active_slot')
      .on(table.subjectKind, table.subjectId, table.exclusiveSlotKey)
      .where(sql`status = 'active' AND exclusive_slot_key IS NOT NULL`)
  ]
);

export const ownedItemInstances = sqliteTable(
  'owned_item_instances',
  {
    id: text('id').primaryKey(),
    ownerKind: text('owner_kind').notNull(),
    ownerId: text('owner_id').notNull(),
    itemRefKind: text('item_ref_kind').notNull(),
    itemRefId: text('item_ref_id').notNull(),
    quantity: integer('quantity').notNull(),
    location: text('location').notNull(),
    assignmentKey: text('assignment_key'),
    moduleStateJson: text('module_state_json').notNull().default('{}'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    check('owned_item_instances_owner_kind_check', sql`owner_kind ${SUBJECT_KINDS}`),
    check(
      'owned_item_instances_quantity_check',
      sql`typeof(quantity) = 'integer' AND quantity >= 1`
    ),
    check(
      'owned_item_instances_location_check',
      sql`location IN ('carried', 'equipped', 'assigned')`
    ),
    index('idx_owned_item_instances_owner').on(
      table.ownerKind,
      table.ownerId,
      table.createdAt,
      table.id
    )
  ]
);

export const preparedPowerStates = sqliteTable(
  'prepared_power_states',
  {
    ownerKind: text('owner_kind').notNull(),
    ownerId: text('owner_id').notNull(),
    powerRefKind: text('power_ref_kind').notNull(),
    powerRefId: text('power_ref_id').notNull(),
    preparedAt: text('prepared_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    primaryKey({
      columns: [table.ownerKind, table.ownerId, table.powerRefKind, table.powerRefId]
    }),
    check('prepared_power_states_owner_kind_check', sql`owner_kind ${SUBJECT_KINDS}`),
    index('idx_prepared_power_states_owner').on(
      table.ownerKind,
      table.ownerId,
      table.preparedAt,
      table.powerRefKind,
      table.powerRefId
    )
  ]
);

// An encounter entity belongs to the session that instantiated it, and goes with it. Its encounter
// is a plain id: combat may start that encounter after the entity exists, or never.
export const instantiatedEncounterEntities = sqliteTable(
  'instantiated_encounter_entities',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    encounterId: text('encounter_id').notNull(),
    blueprintRefKind: text('blueprint_ref_kind').notNull(),
    blueprintRefId: text('blueprint_ref_id').notNull(),
    displayName: text('display_name').notNull(),
    summaryJson: text('summary_json').notNull().default('[]'),
    sideKey: text('side_key'),
    moduleStateJson: text('module_state_json').notNull().default('{}'),
    status: text('status').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    check('instantiated_encounter_entities_status_check', sql`status IN ('active', 'removed')`),
    index('idx_instantiated_encounter_entities_encounter').on(
      table.encounterId,
      table.status,
      table.createdAt,
      table.id
    ),
    index('idx_instantiated_encounter_entities_blueprint').on(
      table.blueprintRefKind,
      table.blueprintRefId
    )
  ]
);
