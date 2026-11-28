import { createDatabase, runMigrations } from '@storywarden/core/database';
import { transactionRunnerOn, gameDatabaseOn } from '@storywarden/core/testing';
import { SqliteCampaignRepository, SqliteSessionRepository } from '@storywarden/campaigns/testing';
import { SqliteCharacterRepository } from '@storywarden/characters/testing';
import {
  SqliteExplanationRepository,
  SqliteTurnRepository,
  SqliteEventLogRepository
} from '@storywarden/audit/testing';
import { SqliteNarrativeConsequenceRepository } from '../infrastructure/persistence/sqlite-narrative-consequence.repository';
import { SqliteNarrativeRefRepository } from '../infrastructure/persistence/sqlite-narrative-ref.repository';
import { SqliteNarrativeThreadRepository } from '../infrastructure/persistence/sqlite-narrative-thread.repository';
import { SqlitePendingNarrativeInfluenceRepository } from '../infrastructure/persistence/sqlite-pending-narrative-influence.repository';
import { SqliteRelationshipStateRepository } from '../infrastructure/persistence/sqlite-relationship-state.repository';
import { NarrativeInfluenceService } from '../application/narrative-influence.service';
import { NarrativeRefResolver } from '../application/narrative-ref-resolver';
import { NarrativeStateService } from '../application/narrative-state.service';
import type { NarrativeInfluenceToolsDeps } from '../presenters/mcp/narrative-influence.tools';
import type { NarrativeStateToolsDeps } from '../presenters/mcp/narrative-state.tools';

/** What the narrative tool classes take together: the deps of both. */
export type NarrativeToolsDeps = NarrativeStateToolsDeps & NarrativeInfluenceToolsDeps;

/**
 * Narrative state over a real in-memory database with narrative definitions for `trust`
 * relationships (npc ↔ npc), `favor_owed` consequences (npc → campaign), and `unresolved_debt`
 * threads (npc → location). `deps` holds what both narrative tool classes take, over the real
 * services; `overrides` replaces some of them. Event metadata points at one started turn.
 */
export function seedNarrativeState(overrides: Partial<NarrativeToolsDeps> = {}) {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const database = gameDatabaseOn(db);
  const campaigns = new SqliteCampaignRepository(db);
  const characters = new SqliteCharacterRepository(database);
  const narrativeRefs = new SqliteNarrativeRefRepository(db);
  const sessions = new SqliteSessionRepository(db);
  const turns = new SqliteTurnRepository(database);
  const explanations = new SqliteExplanationRepository(database);
  const pendingNarrativeInfluences = new SqlitePendingNarrativeInfluenceRepository(db);
  const eventLog = new SqliteEventLogRepository(database);
  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    activePolicyVersion: 1
  });
  const sessionId = sessions.create({ campaignId, title: 'Session 1' });
  const turn = turns.start({ sessionId, policyVersionId: 1 });
  const narrativeStateService = new NarrativeStateService({
    campaignId,
    definitions: {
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
    },
    resolver: new NarrativeRefResolver({ campaignId, campaigns, characters, narrativeRefs }),
    refs: narrativeRefs,
    relationships: new SqliteRelationshipStateRepository(db),
    consequences: new SqliteNarrativeConsequenceRepository(db),
    threads: new SqliteNarrativeThreadRepository(db)
  });
  const transaction = transactionRunnerOn(db);
  const narrativeInfluenceService = new NarrativeInfluenceService({
    sessionId,
    transaction,
    eventLog,
    explanations,
    pending: pendingNarrativeInfluences
  });
  const deps: NarrativeToolsDeps = {
    sessionId,
    turnContextAvailable: true,
    transaction,
    eventLog,
    getEventMetadata: () => ({ turnId: turn.id, policyVersionId: turn.policyVersionId }),
    narrativeStateService,
    pendingNarrativeInfluences,
    narrativeInfluenceService,
    ...overrides
  };

  return {
    deps,
    db,
    campaignId,
    eventLog,
    explanations,
    pendingNarrativeInfluences,
    narrativeInfluenceService,
    sessionId,
    turn,
    turns
  };
}
