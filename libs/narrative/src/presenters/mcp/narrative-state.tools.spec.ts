import { describe, it, vi } from 'vitest';
import type { SessionContext } from '@storywarden/shared/domain';
import * as z from 'zod';
import { defined, expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { NarrativeInfluenceTools } from './narrative-influence.tools';
import { NarrativeStateTools } from './narrative-state.tools';
import { createToolRegistry } from '@storywarden/core/mcp';
import { narrativeToolOutputs } from '../../testing/narrative-tool-outputs';
import { seedNarrativeState, type NarrativeToolsDeps } from '../../testing/seed-narrative-state';
import { PassThroughTransactionRunner } from '@storywarden/core/testing';

const idSchema = z.object({ id: z.string() });

/** The session of the fake deps, without a turn. */
const fakeSession: SessionContext = {
  campaignId: 'campaign-1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
  sessionId: 'session-1'
};

/** The registry of the narrative tool classes over `deps`, in registration order. */
function narrativeRegistry(deps: NarrativeToolsDeps) {
  return createToolRegistry([new NarrativeStateTools(deps), new NarrativeInfluenceTools(deps)]);
}

function fakeNarrativeStateService(): NarrativeToolsDeps['narrativeStateService'] {
  return {
    registerNarrativeRef: notStubbed('narrativeStateService.registerNarrativeRef'),
    upsertRelationshipState: notStubbed('narrativeStateService.upsertRelationshipState'),
    recordNarrativeConsequence: notStubbed('narrativeStateService.recordNarrativeConsequence'),
    advanceNarrativeThread: notStubbed('narrativeStateService.advanceNarrativeThread'),
    promoteNarrativeState: notStubbed('narrativeStateService.promoteNarrativeState'),
    resolveNarrativeState: notStubbed('narrativeStateService.resolveNarrativeState'),
    listNarrativeState: notStubbed('narrativeStateService.listNarrativeState')
  };
}

/** Fake deps whose every service method throws until a test overrides it. */
function fakeNarrativeDeps(overrides: Partial<NarrativeToolsDeps> = {}): NarrativeToolsDeps {
  return {
    session: () => fakeSession,
    turnContextAvailable: true,
    transaction: new PassThroughTransactionRunner(),
    eventLog: createFakeEventLog(),
    narrativeStateService: fakeNarrativeStateService(),
    pendingNarrativeInfluences: { enqueue: notStubbed('pendingNarrativeInfluences.enqueue') },
    narrativeInfluenceService: { persist: notStubbed('narrativeInfluenceService.persist') },
    ...overrides
  };
}

function toolNamed(name: string) {
  return defined(
    narrativeRegistry(fakeNarrativeDeps()).tools.find((tool) => tool.name === name),
    `${name} tool`
  );
}

async function seedTrustRelationship(registry: ReturnType<typeof createToolRegistry>) {
  await registry.execute('register_narrative_ref', {
    refKind: 'npc',
    refId: 'seer',
    displayName: 'The Seer'
  });
  await registry.execute('register_narrative_ref', {
    refKind: 'npc',
    refId: 'oracle',
    displayName: 'The Oracle'
  });

  return idSchema.parse(
    await registry.execute('upsert_relationship_state', {
      kind: 'trust',
      source: { kind: 'npc', id: 'seer' },
      target: { kind: 'npc', id: 'oracle' },
      summary: 'The seer trusts the oracle.'
    })
  );
}

describe('narrative tools', () => {
  it('registers its tools in declaration order', () => {
    expect(narrativeRegistry(fakeNarrativeDeps()).tools.map((tool) => tool.name)).toEqual([
      'register_narrative_ref',
      'upsert_relationship_state',
      'record_narrative_consequence',
      'advance_narrative_thread',
      'promote_narrative_state',
      'resolve_narrative_state',
      'list_narrative_state',
      'record_narrative_influence'
    ]);
  });

  it('mirrors narrative mutations into visibility-aware event-log entries', async () => {
    const { deps, campaignId, eventLog, sessionId } = seedNarrativeState();
    const registry = narrativeRegistry(deps);

    await registry.execute('register_narrative_ref', {
      refKind: 'npc',
      refId: 'seer',
      displayName: 'The Seer',
      metadata: { title: 'oracle' }
    });
    await registry.execute('register_narrative_ref', {
      refKind: 'location',
      refId: 'sanctum',
      displayName: 'Sanctum of Ash'
    });
    await registry.execute('register_narrative_ref', {
      refKind: 'npc',
      refId: 'oracle',
      displayName: 'The Oracle'
    });

    const relationship = idSchema.parse(
      await registry.execute('upsert_relationship_state', {
        kind: 'trust',
        source: { kind: 'npc', id: 'seer' },
        target: { kind: 'npc', id: 'oracle' },
        summary: 'The seer trusts the oracle.'
      })
    );
    const consequence = idSchema.parse(
      await registry.execute('record_narrative_consequence', {
        kind: 'favor_owed',
        subject: { kind: 'npc', id: 'seer' },
        target: { kind: 'campaign', id: campaignId },
        scope: 'campaign',
        summary: 'The seer owes the campaign a favor.',
        detail: { clue: 'smoke in the water' }
      })
    );
    const thread = idSchema.parse(
      await registry.execute('advance_narrative_thread', {
        kind: 'unresolved_debt',
        title: "Resolve the seer's debt",
        subject: { kind: 'npc', id: 'seer' },
        target: { kind: 'location', id: 'sanctum' },
        summary: "The party prepares to settle the seer's debt."
      })
    );

    await expect(
      registry.execute('promote_narrative_state', {
        stateType: 'relationship',
        stateId: relationship.id,
        promotion: 'mechanical_candidate'
      })
    ).resolves.toEqual({
      row: expect.objectContaining({ id: relationship.id, promotion: 'mechanical_candidate' })
    });
    await expect(
      registry.execute('resolve_narrative_state', {
        stateType: 'consequence',
        stateId: consequence.id,
        terminalStatus: 'resolved',
        reasonCode: 'investigated'
      })
    ).resolves.toMatchObject({
      stateType: 'consequence',
      stateId: consequence.id,
      toStatus: 'resolved'
    });
    await expect(registry.execute('list_narrative_state', {})).resolves.toEqual({
      relationships: [expect.objectContaining({ id: relationship.id })],
      consequences: [expect.objectContaining({ id: consequence.id, status: 'resolved' })],
      threads: [expect.objectContaining({ id: thread.id })]
    });

    const byKind = new Map(
      eventLog.listRecent(sessionId, 20).map((entry) => [entry.kind, entry] as const)
    );

    expect(byKind.get('narrative_ref_registered')).toMatchObject({
      visibility: 'owner_audit',
      payload: expect.objectContaining({ refKind: 'npc', refId: 'seer', displayName: 'The Seer' })
    });
    expect(byKind.get('relationship_state_changed')).toMatchObject({
      visibility: 'public',
      payload: expect.objectContaining({
        stateId: relationship.id,
        kind: 'trust',
        source: expect.objectContaining({ kind: 'npc', id: 'oracle' }),
        target: expect.objectContaining({ kind: 'npc', id: 'seer' })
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
      payload: expect.objectContaining({ stateId: thread.id, title: "Resolve the seer's debt" })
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
    const { deps, eventLog, explanations, sessionId, turn } = seedNarrativeState();
    const registry = narrativeRegistry(deps);
    const relationship = await seedTrustRelationship(registry);
    const outcomeEventId = eventLog.append(
      sessionId,
      'gm_response',
      { text: 'The omen changes the party route.' },
      'public',
      { turnId: turn.id, policyVersionId: turn.policyVersionId }
    );

    await expect(
      registry.execute('record_narrative_influence', {
        stateIds: [relationship.id],
        outcomeEventId,
        summary: 'The omen redirects the party toward the sanctum.'
      })
    ).resolves.toMatchObject({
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
        payload: expect.objectContaining({ stateIds: [relationship.id], outcomeEventId })
      })
    ]);
  });

  it('defers an influence without a guessed outcome event id', async () => {
    const { deps, eventLog, sessionId } = seedNarrativeState();
    const registry = narrativeRegistry(deps);
    const relationship = await seedTrustRelationship(registry);

    await expect(
      registry.execute('record_narrative_influence', {
        stateIds: [relationship.id],
        summary: 'The omen redirects the party toward the sanctum.'
      })
    ).resolves.toMatchObject({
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
  });

  it('requires turn metadata for record_narrative_influence', async () => {
    const { deps, campaign, sessionId } = seedNarrativeState();
    const registry = narrativeRegistry({ ...deps, session: () => ({ ...campaign, sessionId }) });
    const relationship = await seedTrustRelationship(registry);

    await expect(
      registry.execute('record_narrative_influence', {
        stateIds: [relationship.id],
        summary: 'The omen redirects the party.'
      })
    ).rejects.toThrow('record_narrative_influence requires turn metadata');
  });

  it('is unavailable without a turn context', async () => {
    const registry = narrativeRegistry(fakeNarrativeDeps({ turnContextAvailable: false }));

    expect(registry.tools.map((tool) => tool.name)).not.toContain('record_narrative_influence');
    await expect(
      registry.execute('record_narrative_influence', { stateIds: ['rel-1'], summary: 'x' })
    ).rejects.toThrow('Unknown tool: record_narrative_influence');
  });

  it('passes numeric state id 0 as "0" to promote and resolve', async () => {
    const row = narrativeToolOutputs.upsert_relationship_state;
    const promoteNarrativeState = vi.fn(() => row);
    const resolveNarrativeState = vi.fn(() => ({
      stateType: 'relationship' as const,
      stateId: '0',
      fromStatus: 'active' as const,
      toStatus: 'superseded' as const,
      reasonCode: 'replaced',
      row: { ...row, status: 'superseded' as const },
      replacementStateId: '0'
    }));
    const registry = narrativeRegistry(
      fakeNarrativeDeps({
        narrativeStateService: {
          ...fakeNarrativeStateService(),
          promoteNarrativeState,
          resolveNarrativeState
        }
      })
    );

    await registry.execute('promote_narrative_state', {
      stateType: 'relationship',
      stateId: 0,
      promotion: 'gm_context'
    });
    await registry.execute('resolve_narrative_state', {
      stateType: 'relationship',
      stateId: 0,
      terminalStatus: 'superseded',
      reasonCode: 'replaced',
      replacementStateId: 0
    });

    expect(promoteNarrativeState).toHaveBeenCalledWith(fakeSession, {
      stateType: 'relationship',
      stateId: '0',
      promotion: 'gm_context'
    });
    expect(resolveNarrativeState).toHaveBeenCalledWith(fakeSession, {
      stateType: 'relationship',
      stateId: '0',
      terminalStatus: 'superseded',
      reasonCode: 'replaced',
      replacementStateId: '0'
    });
  });

  it('rejects a whitespace-only summary before calling the narrative service', async () => {
    const upsertRelationshipState = vi.fn();
    const registry = narrativeRegistry(
      fakeNarrativeDeps({
        narrativeStateService: { ...fakeNarrativeStateService(), upsertRelationshipState }
      })
    );

    await expect(
      registry.execute('upsert_relationship_state', {
        kind: 'trust',
        source: { kind: 'npc', id: 'seer' },
        target: { kind: 'npc', id: 'oracle' },
        summary: '   '
      })
    ).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool upsert_relationship_state: /
    );
    expect(upsertRelationshipState).not.toHaveBeenCalled();
  });

  it('rejects invalid narrative enum values and malformed state ids before calling services', async () => {
    const narrativeStateService = {
      registerNarrativeRef: vi.fn(),
      upsertRelationshipState: vi.fn(),
      recordNarrativeConsequence: vi.fn(),
      advanceNarrativeThread: vi.fn(),
      promoteNarrativeState: vi.fn(),
      resolveNarrativeState: vi.fn(),
      listNarrativeState: vi.fn()
    };
    const registry = narrativeRegistry(fakeNarrativeDeps({ narrativeStateService }));
    const npc = { kind: 'npc', id: 'seer' };
    const invalidCalls: Array<[string, Record<string, unknown>]> = [
      ['register_narrative_ref', { refKind: 'campaign', refId: 'seer', displayName: 'The Seer' }],
      [
        'upsert_relationship_state',
        { kind: 'trust', source: npc, target: npc, summary: 'x', visibility: 'hidden' }
      ],
      [
        'upsert_relationship_state',
        { kind: 'trust', source: npc, target: npc, summary: 'x', promotion: 'legendary' }
      ],
      [
        'record_narrative_consequence',
        { kind: 'omens', scope: 'chapter', summary: 'x', detail: {} }
      ],
      [
        'advance_narrative_thread',
        { kind: 'search', title: 'Search', summary: 'x', nextStatus: 'resolved' }
      ],
      ['promote_narrative_state', { stateType: 'unknown', stateId: 'rel-1', promotion: 'none' }],
      [
        'resolve_narrative_state',
        { stateType: 'relationship', stateId: 'rel-1', terminalStatus: 'finished', reasonCode: 'x' }
      ],
      ['record_narrative_influence', { stateIds: [], outcomeEventId: 1, summary: 'x' }],
      ['record_narrative_influence', { stateIds: [null], outcomeEventId: 1, summary: 'x' }],
      ['record_narrative_influence', { stateIds: ['  '], summary: 'x' }],
      ['list_narrative_state', { extra: true }]
    ];

    for (const [name, input] of invalidCalls) {
      await expect(registry.execute(name, input)).rejects.toThrow(
        new RegExp(`^Input validation error: Invalid arguments for tool ${name}: `)
      );
    }

    for (const method of Object.values(narrativeStateService)) {
      expect(method).not.toHaveBeenCalled();
    }
  });
});

describe('narrative tool schemas', () => {
  it.each([
    ['register_narrative_ref', narrativeToolOutputs.register_narrative_ref],
    ['upsert_relationship_state', narrativeToolOutputs.upsert_relationship_state],
    ['record_narrative_consequence', narrativeToolOutputs.record_narrative_consequence],
    ['advance_narrative_thread', narrativeToolOutputs.advance_narrative_thread],
    ['promote_narrative_state', { row: narrativeToolOutputs.upsert_relationship_state }],
    ['resolve_narrative_state', narrativeToolOutputs.resolve_narrative_state],
    ['list_narrative_state', narrativeToolOutputs.list_narrative_state],
    ['record_narrative_influence', narrativeToolOutputs.record_narrative_influence]
  ])('%s output schema accepts a row', (toolName, output) => {
    expect(toolNamed(toolName).output.safeParse(output).success).toBe(true);
  });

  it('rejects unknown keys in narrative outputs', () => {
    expect(
      toolNamed('register_narrative_ref').output.safeParse({
        ...narrativeToolOutputs.register_narrative_ref,
        extra: true
      }).success
    ).toBe(false);
    expect(
      toolNamed('list_narrative_state').output.safeParse({
        ...narrativeToolOutputs.list_narrative_state,
        extra: true
      }).success
    ).toBe(false);
    expect(
      toolNamed('promote_narrative_state').output.safeParse({
        row: { ...narrativeToolOutputs.upsert_relationship_state, extra: true }
      }).success
    ).toBe(false);
  });

  it('record_narrative_influence output accepts a null event id', () => {
    expect(
      toolNamed('record_narrative_influence').output.safeParse({
        ...narrativeToolOutputs.record_narrative_influence,
        eventId: null
      }).success
    ).toBe(true);
  });

  it('advance_narrative_thread accepts advanced but not resolved as the next status', () => {
    const schema = toolNamed('advance_narrative_thread').input;
    const threadInput = {
      threadId: 'thr-1',
      kind: 'search_party',
      title: 'Search the sanctum',
      subject: { kind: 'npc', id: 'seer' },
      target: { kind: 'location', id: 'sanctum' },
      summary: 'The party prepares to search the sanctum.'
    };

    expect(schema.safeParse({ ...threadInput, nextStatus: 'advanced' }).success).toBe(true);
    expect(schema.safeParse({ ...threadInput, nextStatus: 'resolved' }).success).toBe(false);
  });

  it('record_narrative_influence requires a state id but not an outcome event', () => {
    const schema = toolNamed('record_narrative_influence').input;

    expect(
      schema.safeParse({ stateIds: [], outcomeEventId: 9001, summary: 'The omen.' }).success
    ).toBe(false);
    expect(schema.safeParse({ stateIds: ['rel-1'], summary: 'The omen.' }).success).toBe(true);
  });
});
