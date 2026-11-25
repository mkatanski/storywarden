import { describe, it } from 'vitest';
import { expect } from '../support/expect.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createExplanationRepository } from '../../src/db/repositories/explanation-repository.js';
import { createEventLog } from '../../src/memory/event-log.js';
import { createNarrativeConsequenceRepository } from '../../src/db/repositories/narrative-consequence-repository.js';
import { createNarrativeRefRepository } from '../../src/db/repositories/narrative-ref-repository.js';
import { createPendingNarrativeInfluenceRepository } from '../../src/db/repositories/pending-narrative-influence-repository.js';
import { createNarrativeThreadRepository } from '../../src/db/repositories/narrative-thread-repository.js';
import { createRelationshipStateRepository } from '../../src/db/repositories/relationship-state-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';
import { createTurnRepository } from '../../src/db/repositories/turn-repository.js';
import { createNarrativeRefResolver } from '../../src/narrative-state/ref-resolver.js';
import { createNarrativeStateService } from '../../src/narrative-state/service.js';
import { createNarrativeToolAdapter } from '../../src/engine/narrative-tool-adapter.js';

function createNarrativeHarness() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const narrativeRefs = createNarrativeRefRepository(db);
  const relationships = createRelationshipStateRepository(db);
  const consequences = createNarrativeConsequenceRepository(db);
  const threads = createNarrativeThreadRepository(db);
  const sessions = createSessionRepository(db);
  const turns = createTurnRepository(db);
  const explanations = createExplanationRepository(db);
  const pendingNarrativeInfluences = createPendingNarrativeInfluenceRepository(db);
  const eventLog = createEventLog(db);

  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo',
    activePolicyVersion: 1
  });
  const sessionId = sessions.create({
    campaignId,
    title: 'Session 1'
  });
  const turn = turns.start({
    sessionId,
    policyVersionId: 1
  });

  const resolver = createNarrativeRefResolver({
    campaignId,
    campaigns,
    characters,
    narrativeRefs
  });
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
          properties: {
            clue: {
              type: 'string',
              minLength: 1
            }
          }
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
    resolver,
    refs: narrativeRefs,
    relationships,
    consequences,
    threads
  });
  const adapter = createNarrativeToolAdapter({
    campaignId,
    eventLog,
    explanations,
    pendingNarrativeInfluences,
    narrativeStateService,
    sessionId,
    transaction: (work) => db.transaction(work)(),
    getEventMetadata: () => ({
      turnId: turn.id,
      policyVersionId: turn.policyVersionId
    })
  });

  return {
    adapter,
    campaignId,
    db,
    eventLog,
    explanations,
    sessionId,
    turn,
    turns
  };
}

describe('createNarrativeToolAdapter', () => {
  it('mirrors narrative mutations into visibility-aware event-log entries', async () => {
    const { adapter, campaignId, eventLog, sessionId } = createNarrativeHarness();

    await adapter.handlers.registerNarrativeRef({
      refKind: 'npc',
      refId: 'seer',
      displayName: 'The Seer',
      metadata: { title: 'oracle' }
    });

    await adapter.handlers.registerNarrativeRef({
      refKind: 'location',
      refId: 'sanctum',
      displayName: 'Sanctum of Ash'
    });
    await adapter.handlers.registerNarrativeRef({
      refKind: 'npc',
      refId: 'oracle',
      displayName: 'The Oracle'
    });

    const relationship = await adapter.handlers.upsertRelationshipState({
      kind: 'trust',
      source: {
        kind: 'npc',
        id: 'seer'
      },
      target: {
        kind: 'npc',
        id: 'oracle'
      },
      summary: 'The seer trusts the oracle.'
    });

    const consequence = await adapter.handlers.recordNarrativeConsequence({
      kind: 'favor_owed',
      subject: {
        kind: 'npc',
        id: 'seer'
      },
      target: {
        kind: 'campaign',
        id: campaignId
      },
      scope: 'campaign',
      summary: 'The seer owes the campaign a favor.',
      detail: {
        clue: 'smoke in the water'
      }
    });

    const thread = await adapter.handlers.advanceNarrativeThread({
      kind: 'unresolved_debt',
      title: "Resolve the seer's debt",
      subject: {
        kind: 'npc',
        id: 'seer'
      },
      target: {
        kind: 'location',
        id: 'sanctum'
      },
      summary: "The party prepares to settle the seer's debt."
    });

    const promotedRelationship = await adapter.handlers.promoteNarrativeState({
      stateType: 'relationship',
      stateId: relationship.id,
      promotion: 'mechanical_candidate'
    });

    const resolvedConsequence = await adapter.handlers.resolveNarrativeState({
      stateType: 'consequence',
      stateId: consequence.id,
      terminalStatus: 'resolved',
      reasonCode: 'investigated'
    });

    expect(promotedRelationship).toMatchObject({
      id: relationship.id,
      promotion: 'mechanical_candidate'
    });
    expect(resolvedConsequence).toMatchObject({
      stateType: 'consequence',
      stateId: consequence.id,
      toStatus: 'resolved'
    });

    const recentEvents = eventLog.listRecent(sessionId, 20);
    const byKind = new Map(recentEvents.map((entry) => [entry.kind, entry] as const));

    expect(byKind.get('narrative_ref_registered')).toMatchObject({
      visibility: 'owner_audit',
      payload: expect.objectContaining({
        refKind: 'npc',
        refId: 'seer',
        displayName: 'The Seer'
      })
    });
    expect(byKind.get('relationship_state_changed')).toMatchObject({
      visibility: 'public',
      payload: expect.objectContaining({
        stateId: relationship.id,
        kind: 'trust',
        source: expect.objectContaining({
          kind: 'npc',
          id: 'oracle'
        }),
        target: expect.objectContaining({
          kind: 'npc',
          id: 'seer'
        })
      })
    });
    expect(byKind.get('narrative_consequence_recorded')).toMatchObject({
      visibility: 'owner_audit',
      payload: expect.objectContaining({
        stateId: consequence.id,
        scope: 'campaign',
        summary: 'The seer owes the campaign a favor.'
      })
    });
    expect(byKind.get('narrative_thread_changed')).toMatchObject({
      visibility: 'public',
      payload: expect.objectContaining({
        stateId: thread.id,
        title: "Resolve the seer's debt"
      })
    });
    expect(byKind.get('narrative_state_promoted')).toMatchObject({
      visibility: 'public',
      payload: expect.objectContaining({
        stateType: 'relationship',
        stateId: relationship.id,
        promotion: 'mechanical_candidate'
      })
    });
    expect(byKind.get('narrative_state_resolved')).toMatchObject({
      visibility: 'owner_audit',
      payload: expect.objectContaining({
        stateType: 'consequence',
        stateId: consequence.id,
        fromStatus: 'active',
        toStatus: 'resolved',
        reasonCode: 'investigated'
      })
    });
  });

  it('records narrative influence explanations with state ids and outcome links', async () => {
    const { adapter, campaignId, eventLog, explanations, sessionId, turn } =
      createNarrativeHarness();

    await adapter.handlers.registerNarrativeRef({
      refKind: 'npc',
      refId: 'seer',
      displayName: 'The Seer'
    });
    await adapter.handlers.registerNarrativeRef({
      refKind: 'location',
      refId: 'sanctum',
      displayName: 'Sanctum of Ash'
    });
    await adapter.handlers.registerNarrativeRef({
      refKind: 'npc',
      refId: 'oracle',
      displayName: 'The Oracle'
    });

    const relationship = await adapter.handlers.upsertRelationshipState({
      kind: 'trust',
      source: {
        kind: 'npc',
        id: 'seer'
      },
      target: {
        kind: 'npc',
        id: 'oracle'
      },
      summary: 'The seer trusts the oracle.'
    });
    const consequence = await adapter.handlers.recordNarrativeConsequence({
      kind: 'favor_owed',
      subject: {
        kind: 'npc',
        id: 'seer'
      },
      target: {
        kind: 'campaign',
        id: campaignId
      },
      scope: 'campaign',
      summary: 'The seer owes the campaign a favor.',
      detail: {
        clue: 'smoke in the water'
      }
    });

    const outcomeEventId = eventLog.append(
      sessionId,
      'gm_response',
      { text: 'The omen changes the party route.' },
      'public',
      {
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      }
    );

    const result = await adapter.handlers.recordNarrativeInfluence({
      stateIds: [relationship.id],
      outcomeEventId,
      summary: 'The omen redirects the party toward the sanctum.'
    });

    expect(result).toMatchObject({
      decisionKind: 'narrative_influence',
      outcomeEventId,
      stateIds: [relationship.id]
    });

    expect(explanations.listByTurn(turn.id)).toEqual([
      expect.objectContaining({
        decisionKind: 'narrative_influence',
        outcomeEventId,
        stateIds: [relationship.id],
        visibility: 'owner_audit'
      })
    ]);

    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({
        kind: 'narrative_influence_recorded',
        visibility: 'public',
        payload: expect.objectContaining({
          stateIds: [relationship.id],
          outcomeEventId
        })
      })
    ]);
  });

  it('finalizes deferred narrative influence records once the turn outcome event exists', async () => {
    const { adapter, eventLog, explanations, sessionId, turn, turns } = createNarrativeHarness();

    await adapter.handlers.registerNarrativeRef({
      refKind: 'npc',
      refId: 'seer',
      displayName: 'The Seer'
    });
    await adapter.handlers.registerNarrativeRef({
      refKind: 'npc',
      refId: 'oracle',
      displayName: 'The Oracle'
    });

    const relationship = await adapter.handlers.upsertRelationshipState({
      kind: 'trust',
      source: {
        kind: 'npc',
        id: 'seer'
      },
      target: {
        kind: 'npc',
        id: 'oracle'
      },
      summary: 'The seer trusts the oracle.'
    });

    const pending = await adapter.handlers.recordNarrativeInfluence({
      stateIds: [relationship.id],
      summary: 'The omen redirects the party toward the sanctum.'
    });

    expect(pending).toMatchObject({
      decisionKind: 'narrative_influence',
      eventId: null,
      outcomeEventId: null,
      stateIds: [relationship.id]
    });

    expect(
      eventLog
        .listRecent(sessionId, 2)
        .some((event) => event.kind === 'narrative_influence_recorded')
    ).toBe(false);

    const outcomeEventId = eventLog.append(
      sessionId,
      'gm_response',
      { text: 'The omen changes the party route.' },
      'public',
      {
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      }
    );

    turns.recordGmResponseEventId({
      id: turn.id,
      gmResponseEventId: outcomeEventId
    });

    const finalized = adapter.finalizePendingNarrativeInfluences({
      turnId: turn.id,
      policyVersionId: turn.policyVersionId,
      outcomeEventId
    });

    expect(finalized).toHaveLength(1);
    expect(finalized[0]).toMatchObject({
      decisionKind: 'narrative_influence',
      outcomeEventId,
      stateIds: [relationship.id],
      visibility: 'owner_audit'
    });
    expect(explanations.listByTurn(turn.id)).toEqual([
      expect.objectContaining({
        decisionKind: 'narrative_influence',
        outcomeEventId,
        stateIds: [relationship.id],
        visibility: 'owner_audit'
      })
    ]);
    expect(
      eventLog
        .listRecent(sessionId, 2)
        .some(
          (event) =>
            event.kind === 'narrative_influence_recorded' &&
            event.visibility === 'public' &&
            !Array.isArray(event.payload) &&
            typeof event.payload === 'object' &&
            event.payload !== null &&
            (event.payload as { stateIds?: string[]; outcomeEventId?: number | null })
              .outcomeEventId === outcomeEventId &&
            (event.payload as { stateIds?: string[] }).stateIds?.[0] === relationship.id
        )
    ).toBe(true);
  });

  it('drains pending narrative influence records for completed turns on startup recovery', async () => {
    const { adapter, eventLog, explanations, sessionId, turn, turns } = createNarrativeHarness();

    await adapter.handlers.registerNarrativeRef({
      refKind: 'npc',
      refId: 'seer',
      displayName: 'The Seer'
    });
    await adapter.handlers.registerNarrativeRef({
      refKind: 'npc',
      refId: 'oracle',
      displayName: 'The Oracle'
    });

    const relationship = await adapter.handlers.upsertRelationshipState({
      kind: 'trust',
      source: {
        kind: 'npc',
        id: 'seer'
      },
      target: {
        kind: 'npc',
        id: 'oracle'
      },
      summary: 'The seer trusts the oracle.'
    });

    const pending = await adapter.handlers.recordNarrativeInfluence({
      stateIds: [relationship.id],
      summary: 'The omen redirects the party toward the sanctum.'
    });

    expect(pending).toMatchObject({
      decisionKind: 'narrative_influence',
      eventId: null,
      outcomeEventId: null,
      stateIds: [relationship.id]
    });

    const outcomeEventId = eventLog.append(
      sessionId,
      'gm_response',
      { text: 'The omen changes the party route.' },
      'public',
      {
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      }
    );

    turns.recordGmResponseEventId({
      id: turn.id,
      gmResponseEventId: outcomeEventId
    });

    const recovered = adapter.drainPendingNarrativeInfluencesForSession(sessionId);

    expect(recovered).toHaveLength(1);
    expect(recovered[0]).toMatchObject({
      decisionKind: 'narrative_influence',
      outcomeEventId,
      stateIds: [relationship.id],
      visibility: 'owner_audit'
    });
    expect(explanations.listByTurn(turn.id)).toEqual([
      expect.objectContaining({
        decisionKind: 'narrative_influence',
        outcomeEventId,
        stateIds: [relationship.id],
        visibility: 'owner_audit'
      })
    ]);
    expect(
      eventLog
        .listRecent(sessionId, 2)
        .some(
          (event) =>
            event.kind === 'narrative_influence_recorded' &&
            event.visibility === 'public' &&
            typeof event.payload === 'object' &&
            event.payload !== null &&
            (event.payload as { outcomeEventId?: number | null }).outcomeEventId === outcomeEventId
        )
    ).toBe(true);
  });
});
