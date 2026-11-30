import { afterEach, describe, it, vi } from 'vitest';
import type { SessionContext } from '@storywarden/shared/domain';
import * as z from 'zod';
import { defined, expect } from '@storywarden/shared/testing';
import { AdvanceNarrativeThreadHandler } from '../../application/commands/advance-narrative-thread.handler';
import { PromoteNarrativeStateCommand } from '../../application/commands/promote-narrative-state.command';
import { PromoteNarrativeStateHandler } from '../../application/commands/promote-narrative-state.handler';
import { RecordNarrativeConsequenceHandler } from '../../application/commands/record-narrative-consequence.handler';
import { RecordNarrativeInfluenceCommand } from '../../application/commands/record-narrative-influence.command';
import { RecordNarrativeInfluenceHandler } from '../../application/commands/record-narrative-influence.handler';
import { RegisterNarrativeRefCommand } from '../../application/commands/register-narrative-ref.command';
import { RegisterNarrativeRefHandler } from '../../application/commands/register-narrative-ref.handler';
import { ResolveNarrativeStateCommand } from '../../application/commands/resolve-narrative-state.command';
import { ResolveNarrativeStateHandler } from '../../application/commands/resolve-narrative-state.handler';
import { UpsertRelationshipStateCommand } from '../../application/commands/upsert-relationship-state.command';
import { UpsertRelationshipStateHandler } from '../../application/commands/upsert-relationship-state.handler';
import { ListNarrativeStateHandler } from '../../application/queries/list-narrative-state.handler';
import { ListNarrativeStateQuery } from '../../application/queries/list-narrative-state.query';
import {
  createToolRegistry,
  type SessionToolRegistry,
  type ToolRegistryOptions
} from '@storywarden/core/mcp';
import {
  closeNarrative,
  openNarrative,
  toolSpecDefinitions,
  type NarrativeFixture
} from '../../testing/narrative-fixture';
import { narrativeToolOutputs } from '../../testing/narrative-tool-outputs';

const idSchema = z.object({ id: z.string() });

/** The session of the specs whose handlers are spied on, without a turn. */
const fakeSession: SessionContext = {
  campaignId: 'campaign-1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
  sessionId: 'session-1'
};

/** The registry of the narrative tool classes of `fixture`, in registration order. */
function narrativeRegistry(
  fixture: NarrativeFixture,
  options: ToolRegistryOptions = { turnContextAvailable: true }
) {
  return createToolRegistry([fixture.stateTools, fixture.influenceTools], options);
}

/**
 * The narrative fixture with the `execute` of every handler the tools dispatch to replaced by a
 * spy, so a spec sees the commands and queries the tools dispatch. `handlers` holds the spies.
 */
async function spiedNarrativeHandlers() {
  const fixture = await openNarrative(toolSpecDefinitions());
  const { moduleRef } = fixture;
  const handlers = {
    registerNarrativeRef: vi.spyOn(moduleRef.get(RegisterNarrativeRefHandler), 'execute'),
    upsertRelationshipState: vi.spyOn(moduleRef.get(UpsertRelationshipStateHandler), 'execute'),
    recordNarrativeConsequence: vi.spyOn(
      moduleRef.get(RecordNarrativeConsequenceHandler),
      'execute'
    ),
    advanceNarrativeThread: vi.spyOn(moduleRef.get(AdvanceNarrativeThreadHandler), 'execute'),
    promoteNarrativeState: vi.spyOn(moduleRef.get(PromoteNarrativeStateHandler), 'execute'),
    resolveNarrativeState: vi.spyOn(moduleRef.get(ResolveNarrativeStateHandler), 'execute'),
    listNarrativeState: vi.spyOn(moduleRef.get(ListNarrativeStateHandler), 'execute'),
    recordNarrativeInfluence: vi.spyOn(moduleRef.get(RecordNarrativeInfluenceHandler), 'execute')
  };

  return { fixture, handlers };
}

async function toolNamed(name: string) {
  return defined(
    narrativeRegistry(await openNarrative()).tools.find((tool) => tool.name === name),
    `${name} tool`
  );
}

afterEach(closeNarrative);

async function seedTrustRelationship(registry: SessionToolRegistry) {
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
  it('registers its tools in declaration order', async () => {
    expect(narrativeRegistry(await openNarrative()).tools.map((tool) => tool.name)).toEqual([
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
    const seed = await openNarrative(toolSpecDefinitions());
    const { campaignId, eventLog, sessionId } = seed;
    const registry = narrativeRegistry(seed).bind(seed.session);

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
    const seed = await openNarrative(toolSpecDefinitions());
    const { eventLog, explanations, sessionId, turn } = seed;
    const registry = narrativeRegistry(seed).bind(seed.session);
    const relationship = await seedTrustRelationship(registry);
    const outcomeEventId = eventLog.append(
      sessionId,
      'gm_response',
      { text: 'The omen changes the party route.' },
      { visibility: 'public', turn: { turnId: turn.id, policyVersionId: turn.policyVersionId } }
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
    const seed = await openNarrative(toolSpecDefinitions());
    const { eventLog, sessionId } = seed;
    const registry = narrativeRegistry(seed).bind(seed.session);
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
    const seed = await openNarrative(toolSpecDefinitions());
    const { campaign, sessionId } = seed;
    const registry = narrativeRegistry(seed).bind({ ...campaign, sessionId });
    const relationship = await seedTrustRelationship(registry);

    await expect(
      registry.execute('record_narrative_influence', {
        stateIds: [relationship.id],
        summary: 'The omen redirects the party.'
      })
    ).rejects.toThrow('record_narrative_influence requires turn metadata');
  });

  it('is unavailable without a turn context', async () => {
    const { fixture, handlers } = await spiedNarrativeHandlers();
    const registry = narrativeRegistry(fixture, {
      turnContextAvailable: false
    }).bind(fakeSession);

    expect(registry.tools.map((tool) => tool.name)).not.toContain('record_narrative_influence');
    await expect(
      registry.execute('record_narrative_influence', { stateIds: ['rel-1'], summary: 'x' })
    ).rejects.toThrow('Unknown tool: record_narrative_influence');
    expect(handlers.recordNarrativeInfluence).not.toHaveBeenCalled();
  });

  it('passes numeric state id 0 as "0" to promote and resolve', async () => {
    const row = narrativeToolOutputs.upsert_relationship_state;
    const { fixture, handlers } = await spiedNarrativeHandlers();
    const promoteNarrativeState = handlers.promoteNarrativeState.mockResolvedValue(row);
    const resolveNarrativeState = handlers.resolveNarrativeState.mockResolvedValue({
      stateType: 'relationship',
      stateId: '0',
      fromStatus: 'active',
      toStatus: 'superseded',
      reasonCode: 'replaced',
      row: { ...row, status: 'superseded' },
      replacementStateId: '0'
    });
    const registry = narrativeRegistry(fixture).bind(fakeSession);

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

    expect(promoteNarrativeState).toHaveBeenCalledWith(
      new PromoteNarrativeStateCommand(fakeSession, {
        stateType: 'relationship',
        stateId: '0',
        promotion: 'gm_context'
      })
    );
    expect(resolveNarrativeState).toHaveBeenCalledWith(
      new ResolveNarrativeStateCommand(fakeSession, {
        stateType: 'relationship',
        stateId: '0',
        terminalStatus: 'superseded',
        reasonCode: 'replaced',
        replacementStateId: '0'
      })
    );
  });

  it('dispatches the command or query of each tool with its parsed input and the session', async () => {
    const { fixture, handlers } = await spiedNarrativeHandlers();
    const registry = narrativeRegistry(fixture).bind(fakeSession);
    const relationship = {
      kind: 'trust',
      source: { kind: 'npc', id: 'seer' },
      target: { kind: 'npc', id: 'oracle' },
      summary: 'The seer trusts the oracle.'
    } as const;

    handlers.registerNarrativeRef.mockResolvedValue(narrativeToolOutputs.register_narrative_ref);
    handlers.upsertRelationshipState.mockResolvedValue(
      narrativeToolOutputs.upsert_relationship_state
    );
    const snapshot = narrativeToolOutputs.list_narrative_state;
    const influence = narrativeToolOutputs.record_narrative_influence;

    handlers.listNarrativeState.mockResolvedValue({
      relationships: [...snapshot.relationships],
      consequences: [...snapshot.consequences],
      threads: [...snapshot.threads]
    });
    handlers.recordNarrativeInfluence.mockResolvedValue({
      ...influence,
      stateIds: [...influence.stateIds]
    });

    await expect(
      registry.execute('register_narrative_ref', {
        refKind: 'npc',
        refId: 7,
        displayName: 'The Seer'
      })
    ).resolves.toEqual(narrativeToolOutputs.register_narrative_ref);
    await registry.execute('upsert_relationship_state', relationship);
    await registry.execute('upsert_relationship_state', {
      ...relationship,
      supersedes: { reasonCode: ' betrayal ' }
    });
    await registry.execute('list_narrative_state', {});
    await registry.execute('record_narrative_influence', {
      stateIds: ['rel-1'],
      summary: 'The omen steadies the party.'
    });

    expect(handlers.registerNarrativeRef).toHaveBeenCalledWith(
      new RegisterNarrativeRefCommand(fakeSession, {
        refKind: 'npc',
        refId: '7',
        displayName: 'The Seer'
      })
    );
    expect(handlers.upsertRelationshipState).toHaveBeenCalledWith(
      new UpsertRelationshipStateCommand(fakeSession, relationship)
    );
    expect(handlers.upsertRelationshipState).toHaveBeenLastCalledWith(
      new UpsertRelationshipStateCommand(fakeSession, {
        ...relationship,
        supersedes: { reasonCode: 'betrayal' }
      })
    );
    expect(handlers.listNarrativeState).toHaveBeenCalledWith(
      new ListNarrativeStateQuery(fakeSession)
    );
    expect(handlers.recordNarrativeInfluence).toHaveBeenCalledWith(
      new RecordNarrativeInfluenceCommand(fakeSession, {
        stateIds: ['rel-1'],
        summary: 'The omen steadies the party.'
      })
    );
  });

  it('rejects a whitespace-only summary before dispatching a command', async () => {
    const { fixture, handlers } = await spiedNarrativeHandlers();
    const { upsertRelationshipState } = handlers;
    const registry = narrativeRegistry(fixture).bind(fakeSession);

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

  it('rejects invalid narrative enum values and malformed state ids before dispatching', async () => {
    const { fixture, handlers } = await spiedNarrativeHandlers();
    const registry = narrativeRegistry(fixture).bind(fakeSession);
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
        'upsert_relationship_state',
        { kind: 'trust', source: npc, target: npc, summary: 'x', supersedes: { reasonCode: ' ' } }
      ],
      [
        'upsert_relationship_state',
        {
          kind: 'trust',
          source: npc,
          target: npc,
          summary: 'x',
          supersedes: { reasonCode: 'x', stateId: 'rel-1' }
        }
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

    for (const handler of Object.values(handlers)) {
      expect(handler).not.toHaveBeenCalled();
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
  ])('%s output schema accepts a row', async (toolName, output) => {
    expect((await toolNamed(toolName)).output.safeParse(output).success).toBe(true);
  });

  it('rejects unknown keys in narrative outputs', async () => {
    expect(
      (await toolNamed('register_narrative_ref')).output.safeParse({
        ...narrativeToolOutputs.register_narrative_ref,
        extra: true
      }).success
    ).toBe(false);
    expect(
      (await toolNamed('list_narrative_state')).output.safeParse({
        ...narrativeToolOutputs.list_narrative_state,
        extra: true
      }).success
    ).toBe(false);
    expect(
      (await toolNamed('promote_narrative_state')).output.safeParse({
        row: { ...narrativeToolOutputs.upsert_relationship_state, extra: true }
      }).success
    ).toBe(false);
  });

  it('record_narrative_influence output accepts a null event id', async () => {
    expect(
      (await toolNamed('record_narrative_influence')).output.safeParse({
        ...narrativeToolOutputs.record_narrative_influence,
        eventId: null
      }).success
    ).toBe(true);
  });

  it('advance_narrative_thread accepts advanced but not resolved as the next status', async () => {
    const schema = (await toolNamed('advance_narrative_thread')).input;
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

  it('record_narrative_influence requires a state id but not an outcome event', async () => {
    const schema = (await toolNamed('record_narrative_influence')).input;

    expect(
      schema.safeParse({ stateIds: [], outcomeEventId: 9001, summary: 'The omen.' }).success
    ).toBe(false);
    expect(schema.safeParse({ stateIds: ['rel-1'], summary: 'The omen.' }).success).toBe(true);
  });
});
