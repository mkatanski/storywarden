import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { transactionRunnerOn, gameDatabaseOn, drizzleDatabaseOn } from '@storywarden/core/testing';
import { SqliteCampaignRepository, SqliteSessionRepository } from '@storywarden/campaigns/testing';
import { DrizzleCharacterRepository } from '@storywarden/characters/testing';
import {
  DrizzleExplanationRepository,
  DrizzleTurnRepository,
  DrizzleEventLogRepository
} from '@storywarden/audit/testing';
import { SqliteNarrativeConsequenceRepository } from '../infrastructure/persistence/sqlite-narrative-consequence.repository';
import { SqliteNarrativeRefRepository } from '../infrastructure/persistence/sqlite-narrative-ref.repository';
import { SqliteNarrativeThreadRepository } from '../infrastructure/persistence/sqlite-narrative-thread.repository';
import { SqlitePendingNarrativeInfluenceRepository } from '../infrastructure/persistence/sqlite-pending-narrative-influence.repository';
import { SqliteRelationshipStateRepository } from '../infrastructure/persistence/sqlite-relationship-state.repository';
import { NarrativeInfluenceService } from '../application/narrative-influence.service';
import { NarrativeRefResolver } from '../application/narrative-ref-resolver';
import { NarrativeStateService } from '../application/narrative-state.service';
import { StaticNarrativeSystemSource } from './narrative-systems';

/**
 * Narrative state over a real in-memory database with narrative definitions for `trust`
 * relationships (npc ↔ npc), `favor_owed` consequences (npc → campaign), and `unresolved_debt`
 * threads (npc → location), with the real services both narrative tool classes take. The
 * session's turn is one started turn.
 */
export function seedNarrativeState() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const database = gameDatabaseOn(db);
  const drizzle = drizzleDatabaseOn(db);

  const campaigns = new SqliteCampaignRepository(database);
  const characters = new DrizzleCharacterRepository(drizzle);
  const narrativeRefs = new SqliteNarrativeRefRepository(database);
  const sessions = new SqliteSessionRepository(database);
  const turns = new DrizzleTurnRepository(drizzle);
  const explanations = new DrizzleExplanationRepository(drizzle);
  const pendingNarrativeInfluences = new SqlitePendingNarrativeInfluenceRepository(database);
  const eventLog = new DrizzleEventLogRepository(drizzle);
  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    activePolicyVersion: 1
  });
  const sessionId = sessions.create({ campaignId, title: 'Session 1' });
  const turn = turns.start({ sessionId, policyVersionId: 1 });
  const campaign: CampaignContext = {
    campaignId,
    system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' }
  };
  const session: SessionContext = {
    ...campaign,
    sessionId,
    turn: { turnId: turn.id, policyVersionId: turn.policyVersionId }
  };
  const systems = new StaticNarrativeSystemSource({
    relationshipKinds: [
      {
        id: 'trust',
        sourceKinds: ['npc'],
        targetKinds: ['npc'],
        directional: false,
        valueMode: 'integer',
        defaultVisibility: 'public',
        allowVisibilityOverride: false
      }
    ],
    consequenceKinds: [
      {
        id: 'favor_owed',
        subjectKinds: ['npc'],
        targetKinds: ['campaign'],
        scopes: ['campaign'],
        detailSchema: 'favor_owed',
        defaultVisibility: 'owner_audit',
        allowedVisibilityOverrides: ['gm_hidden', 'reveal_later']
      }
    ],
    detailSchemas: {
      favor_owed: {
        type: 'object',
        required: ['clue'],
        additionalProperties: false,
        properties: { clue: { type: 'string', minLength: 1 } }
      }
    },
    threadKinds: [
      {
        id: 'unresolved_debt',
        subjectKinds: ['npc'],
        targetKinds: ['location'],
        defaultVisibility: 'public',
        allowVisibilityOverride: true
      }
    ]
  });
  const narrativeStateService = new NarrativeStateService(
    narrativeRefs,
    new SqliteRelationshipStateRepository(database),
    new SqliteNarrativeConsequenceRepository(database),
    new SqliteNarrativeThreadRepository(database),
    new NarrativeRefResolver(campaigns, characters, narrativeRefs),
    systems
  );
  const transaction = transactionRunnerOn(db);
  const narrativeInfluenceService = new NarrativeInfluenceService(
    transaction,
    eventLog,
    explanations,
    pendingNarrativeInfluences
  );
  return {
    db,
    campaign,
    campaignId,
    session,
    transaction,
    eventLog,
    explanations,
    narrativeStateService,
    pendingNarrativeInfluences,
    narrativeInfluenceService,
    sessionId,
    turn,
    turns
  };
}
