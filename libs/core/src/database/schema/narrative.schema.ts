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
import { turns } from './audit.schema';
import { campaigns } from './campaigns.schema';

// The narrative context's tables: the narrative influences of a turn that wait for its explanation,
// and each campaign's narrative refs, relationships, consequences and threads.

const VISIBILITIES = sql`IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')`;
const PROMOTIONS = sql`IN ('none', 'gm_context', 'mechanical_candidate')`;
const PAIRED_SUBJECT_REF = sql`(subject_ref_kind IS NULL AND subject_ref_id IS NULL) OR (subject_ref_kind IS NOT NULL AND subject_ref_id IS NOT NULL)`;
const PAIRED_TARGET_REF = sql`(target_ref_kind IS NULL AND target_ref_id IS NULL) OR (target_ref_kind IS NOT NULL AND target_ref_id IS NOT NULL)`;

export const pendingNarrativeInfluences = sqliteTable(
  'pending_narrative_influences',
  {
    explanationRef: text('explanation_ref').primaryKey(),
    turnId: text('turn_id')
      .notNull()
      .references(() => turns.id, { onDelete: 'cascade' }),
    policyVersionId: integer('policy_version_id').notNull(),
    stateIdsJson: text('state_ids_json').notNull(),
    visibility: text('visibility').notNull(),
    decisionKind: text('decision_kind').notNull(),
    summary: text('summary').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    check('pending_narrative_influences_visibility_check', sql`visibility ${VISIBILITIES}`),
    check(
      'pending_narrative_influences_decision_kind_check',
      sql`decision_kind = 'narrative_influence'`
    ),
    index('idx_pending_narrative_influences_turn').on(
      table.turnId,
      sql`created_at ASC`,
      sql`explanation_ref ASC`
    )
  ]
);

export const campaignNarrativeRefs = sqliteTable(
  'campaign_narrative_refs',
  {
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    refKind: text('ref_kind').notNull(),
    refId: text('ref_id').notNull(),
    displayName: text('display_name').notNull(),
    status: text('status').notNull(),
    metadataJson: text('metadata_json').notNull().default('{}'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    primaryKey({ columns: [table.campaignId, table.refKind, table.refId] }),
    check('campaign_narrative_refs_ref_kind_check', sql`ref_kind IN ('npc', 'location')`),
    check('campaign_narrative_refs_status_check', sql`status IN ('active', 'retired')`)
  ]
);

export const relationshipStates = sqliteTable(
  'relationship_states',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    sourceRefKind: text('source_ref_kind').notNull(),
    sourceRefId: text('source_ref_id').notNull(),
    targetRefKind: text('target_ref_kind').notNull(),
    targetRefId: text('target_ref_id').notNull(),
    summary: text('summary').notNull(),
    visibility: text('visibility').notNull(),
    promotion: text('promotion').notNull(),
    status: text('status').notNull(),
    strengthValue: integer('strength_value'),
    rankKey: text('rank_key'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    // One active relationship per kind and endpoints. A retired or superseded one keeps its row
    // for the audit and leaves the key free for a new relationship.
    uniqueIndex('idx_relationship_states_one_active_per_key')
      .on(
        table.campaignId,
        table.kind,
        table.sourceRefKind,
        table.sourceRefId,
        table.targetRefKind,
        table.targetRefId
      )
      .where(sql`status = 'active'`),
    check('relationship_states_visibility_check', sql`visibility ${VISIBILITIES}`),
    check('relationship_states_promotion_check', sql`promotion ${PROMOTIONS}`),
    check('relationship_states_status_check', sql`status IN ('active', 'retired', 'superseded')`),
    index('idx_relationship_states_campaign').on(
      table.campaignId,
      sql`updated_at DESC`,
      sql`id DESC`
    )
  ]
);

export const narrativeConsequences = sqliteTable(
  'narrative_consequences',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    subjectRefKind: text('subject_ref_kind'),
    subjectRefId: text('subject_ref_id'),
    targetRefKind: text('target_ref_kind'),
    targetRefId: text('target_ref_id'),
    scope: text('scope').notNull(),
    summary: text('summary').notNull(),
    detailJson: text('detail_json').notNull().default('{}'),
    visibility: text('visibility').notNull(),
    promotion: text('promotion').notNull(),
    status: text('status').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    check('narrative_consequences_scope_check', sql`scope IN ('scene', 'session', 'campaign')`),
    check('narrative_consequences_visibility_check', sql`visibility ${VISIBILITIES}`),
    check('narrative_consequences_promotion_check', sql`promotion ${PROMOTIONS}`),
    check(
      'narrative_consequences_status_check',
      sql`status IN ('active', 'resolved', 'superseded', 'retired')`
    ),
    check('narrative_consequences_subject_ref_check', PAIRED_SUBJECT_REF),
    check('narrative_consequences_target_ref_check', PAIRED_TARGET_REF),
    index('idx_narrative_consequences_campaign').on(
      table.campaignId,
      sql`updated_at DESC`,
      sql`id DESC`
    )
  ]
);

export const narrativeThreads = sqliteTable(
  'narrative_threads',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    subjectRefKind: text('subject_ref_kind'),
    subjectRefId: text('subject_ref_id'),
    targetRefKind: text('target_ref_kind'),
    targetRefId: text('target_ref_id'),
    summary: text('summary').notNull(),
    visibility: text('visibility').notNull(),
    promotion: text('promotion').notNull(),
    status: text('status').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    check('narrative_threads_visibility_check', sql`visibility ${VISIBILITIES}`),
    check('narrative_threads_promotion_check', sql`promotion ${PROMOTIONS}`),
    check(
      'narrative_threads_status_check',
      sql`status IN ('open', 'advanced', 'resolved', 'closed', 'superseded')`
    ),
    check('narrative_threads_subject_ref_check', PAIRED_SUBJECT_REF),
    check('narrative_threads_target_ref_check', PAIRED_TARGET_REF),
    index('idx_narrative_threads_campaign').on(table.campaignId, sql`updated_at DESC`, sql`id DESC`)
  ]
);
