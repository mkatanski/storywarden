import { createDatabase, runMigrations } from '#infra/db/database.js';
import { SqliteCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { SqliteCharacterRepository } from '#domains/actors/characters/character-repository.js';
import { SqliteExplanationRepository } from '#domains/audit/explanation-repository.js';
import { SqliteNarrativeConsequenceRepository } from '#domains/narrative/narrative-consequence-repository.js';
import { SqliteNarrativeRefRepository } from '#domains/narrative/narrative-ref-repository.js';
import { SqliteNarrativeThreadRepository } from '#domains/narrative/narrative-thread-repository.js';
import { SqlitePendingNarrativeInfluenceRepository } from '#domains/narrative/pending-narrative-influence-repository.js';
import { SqliteRelationshipStateRepository } from '#domains/narrative/relationship-state-repository.js';
import { SqliteSessionRepository } from '#domains/campaign/sessions/session-repository.js';
import { SqliteTurnRepository } from '#domains/audit/turn-repository.js';
import { SqliteEventLog } from '#domains/audit/event-log.js';
import { NarrativeInfluenceService } from '#domains/narrative/narrative-influence-service.js';
import { NarrativeRefResolver } from '#domains/narrative/ref-resolver.js';
import { NarrativeStateService } from '#domains/narrative/service.js';
import type { NarrativeInfluenceToolsDeps, NarrativeStateToolsDeps } from '#tools/narrative.js';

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

  const campaigns = new SqliteCampaignRepository(db);
  const characters = new SqliteCharacterRepository(db);
  const narrativeRefs = new SqliteNarrativeRefRepository(db);
  const sessions = new SqliteSessionRepository(db);
  const turns = new SqliteTurnRepository(db);
  const explanations = new SqliteExplanationRepository(db);
  const pendingNarrativeInfluences = new SqlitePendingNarrativeInfluenceRepository(db);
  const eventLog = new SqliteEventLog(db);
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
  const transaction = <T>(work: () => T) => db.transaction(work)();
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
