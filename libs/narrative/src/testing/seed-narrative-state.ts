import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { transactionRunnerOn, gameDatabaseOn, drizzleDatabaseOn } from '@storywarden/core/testing';
import {
  DrizzleCampaignRepository,
  DrizzleSessionRepository
} from '@storywarden/campaigns/testing';
import { SqliteCharacterRepository } from '@storywarden/characters/testing';
import {
  DrizzleExplanationRepository,
  DrizzleTurnRepository,
  DrizzleEventLogRepository
} from '@storywarden/audit/testing';
import { DrizzleNarrativeConsequenceRepository } from '../infrastructure/persistence/drizzle-narrative-consequence.repository';
import { DrizzleNarrativeRefRepository } from '../infrastructure/persistence/drizzle-narrative-ref.repository';
import { DrizzleNarrativeThreadRepository } from '../infrastructure/persistence/drizzle-narrative-thread.repository';
import { DrizzlePendingNarrativeInfluenceRepository } from '../infrastructure/persistence/drizzle-pending-narrative-influence.repository';
import { DrizzleRelationshipStateRepository } from '../infrastructure/persistence/drizzle-relationship-state.repository';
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

  const campaigns = new DrizzleCampaignRepository(drizzle);
  const characters = new SqliteCharacterRepository(database);
  const narrativeRefs = new DrizzleNarrativeRefRepository(drizzle);
  const sessions = new DrizzleSessionRepository(drizzle);
  const turns = new DrizzleTurnRepository(drizzle);
  const explanations = new DrizzleExplanationRepository(drizzle);
  const pendingNarrativeInfluences = new DrizzlePendingNarrativeInfluenceRepository(drizzle);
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
    new DrizzleRelationshipStateRepository(drizzle),
    new DrizzleNarrativeConsequenceRepository(drizzle),
    new DrizzleNarrativeThreadRepository(drizzle),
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
