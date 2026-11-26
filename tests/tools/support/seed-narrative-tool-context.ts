import { createDatabase, runMigrations } from '../../../src/db/database.js';
import { createCampaignRepository } from '../../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../../src/db/repositories/character-repository.js';
import { createExplanationRepository } from '../../../src/db/repositories/explanation-repository.js';
import { createNarrativeConsequenceRepository } from '../../../src/db/repositories/narrative-consequence-repository.js';
import { createNarrativeRefRepository } from '../../../src/db/repositories/narrative-ref-repository.js';
import { createNarrativeThreadRepository } from '../../../src/db/repositories/narrative-thread-repository.js';
import { createPendingNarrativeInfluenceRepository } from '../../../src/db/repositories/pending-narrative-influence-repository.js';
import { createRelationshipStateRepository } from '../../../src/db/repositories/relationship-state-repository.js';
import { createSessionRepository } from '../../../src/db/repositories/session-repository.js';
import { createTurnRepository } from '../../../src/db/repositories/turn-repository.js';
import { createEventLog } from '../../../src/memory/event-log.js';
import { createNarrativeRefResolver } from '../../../src/narrative-state/ref-resolver.js';
import { createNarrativeStateService } from '../../../src/narrative-state/service.js';
import type { ToolContext } from '../../../src/tools/context.js';
import { createFakeToolContext } from './fake-tool-context.js';

/**
 * A `ToolContext` over a real in-memory database with narrative definitions for `trust`
 * relationships (npc ↔ npc), `favor_owed` consequences (npc → campaign), and `unresolved_debt`
 * threads (npc → location). Event metadata points at one started turn.
 */
export function seedNarrativeToolContext(overrides: Partial<ToolContext> = {}) {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const narrativeRefs = createNarrativeRefRepository(db);
  const sessions = createSessionRepository(db);
  const turns = createTurnRepository(db);
  const explanations = createExplanationRepository(db);
  const pendingNarrativeInfluences = createPendingNarrativeInfluenceRepository(db);
  const eventLog = createEventLog(db);
  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    activePolicyVersion: 1
  });
  const sessionId = sessions.create({ campaignId, title: 'Session 1' });
  const turn = turns.start({ sessionId, policyVersionId: 1 });
  const narrativeStateService = createNarrativeStateService({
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
    resolver: createNarrativeRefResolver({ campaignId, campaigns, characters, narrativeRefs }),
    refs: narrativeRefs,
    relationships: createRelationshipStateRepository(db),
    consequences: createNarrativeConsequenceRepository(db),
    threads: createNarrativeThreadRepository(db)
  });
  const ctx = createFakeToolContext({
    campaignId,
    sessionId,
    transaction: (work) => db.transaction(work)(),
    eventLog,
    explanations,
    pendingNarrativeInfluences,
    narrativeStateService,
    getEventMetadata: () => ({ turnId: turn.id, policyVersionId: turn.policyVersionId }),
    ...overrides
  });

  return { ctx, db, campaignId, eventLog, explanations, sessionId, turn, turns };
}
