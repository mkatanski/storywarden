import { describe, it, vi } from 'vitest';
import type { SessionContext } from '@storywarden/shared/domain';
import * as z from 'zod';
import { defined, expect, notStubbed } from '@storywarden/shared/testing';
import { EventLogRepository } from '@storywarden/audit';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { TransactionRunner } from '@storywarden/core/database';
import { NarrativeInfluenceService } from '../../application/narrative-influence.service';
import { NarrativeStateService } from '../../application/narrative-state.service';
import { PendingNarrativeInfluenceRepository } from '../../application/ports/pending-narrative-influence.repository';
import { NarrativeInfluenceTools } from './narrative-influence.tools';
import { NarrativeStateTools } from './narrative-state.tools';
import {
  createToolRegistry,
  type SessionToolRegistry,
  type ToolRegistryOptions
} from '@storywarden/core/mcp';
import { narrativeToolOutputs } from '../../testing/narrative-tool-outputs';
import { seedNarrativeState } from '../../testing/seed-narrative-state';
import { PassThroughTransactionRunner } from '@storywarden/core/testing';

const idSchema = z.object({ id: z.string() });

/** The session of the stubbed services, without a turn. */
const fakeSession: SessionContext = {
  campaignId: 'campaign-1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
  sessionId: 'session-1'
};

/** What the two narrative tool classes take. */
type NarrativeToolServices = {
  narrativeStateService: NarrativeStateService;
  pendingNarrativeInfluences: PendingNarrativeInfluenceRepository;
  narrativeInfluenceService: NarrativeInfluenceService;
  eventLog: EventLogRepository;
  transaction: TransactionRunner;
};

/** The registry of the narrative tool classes over `services`, in registration order. */
function narrativeRegistry(
  services: NarrativeToolServices,
  options: ToolRegistryOptions = { turnContextAvailable: true }
) {
  const { narrativeStateService, eventLog, transaction } = services;

  return createToolRegistry(
    [
      new NarrativeStateTools(narrativeStateService, eventLog, transaction),
      new NarrativeInfluenceTools(
        narrativeStateService,
        services.pendingNarrativeInfluences,
        services.narrativeInfluenceService,
        transaction
      )
    ],
    options
  );
}

/**
 * The seeded services, with every method the tools reach replaced by one that throws until a test
 * stubs it, an event log that keeps its appends, and a transaction that runs the work as it is.
 * `stateMethods` holds the spies of the narrative state service.
 */
function stubbedNarrativeServices() {
  const { narrativeStateService, pendingNarrativeInfluences, narrativeInfluenceService } =
    seedNarrativeState();
  const stateMethods = {
    registerNarrativeRef: vi
      .spyOn(narrativeStateService, 'registerNarrativeRef')
      .mockImplementation(notStubbed('narrativeStateService.registerNarrativeRef')),
    upsertRelationshipState: vi
      .spyOn(narrativeStateService, 'upsertRelationshipState')
      .mockImplementation(notStubbed('narrativeStateService.upsertRelationshipState')),
    recordNarrativeConsequence: vi
      .spyOn(narrativeStateService, 'recordNarrativeConsequence')
      .mockImplementation(notStubbed('narrativeStateService.recordNarrativeConsequence')),
    advanceNarrativeThread: vi
      .spyOn(narrativeStateService, 'advanceNarrativeThread')
      .mockImplementation(notStubbed('narrativeStateService.advanceNarrativeThread')),
    promoteNarrativeState: vi
      .spyOn(narrativeStateService, 'promoteNarrativeState')
      .mockImplementation(notStubbed('narrativeStateService.promoteNarrativeState')),
    resolveNarrativeState: vi
      .spyOn(narrativeStateService, 'resolveNarrativeState')
      .mockImplementation(notStubbed('narrativeStateService.resolveNarrativeState')),
    listNarrativeState: vi
      .spyOn(narrativeStateService, 'listNarrativeState')
      .mockImplementation(notStubbed('narrativeStateService.listNarrativeState'))
  };
  vi.spyOn(pendingNarrativeInfluences, 'enqueue').mockImplementation(
    notStubbed('pendingNarrativeInfluences.enqueue')
  );
  vi.spyOn(narrativeInfluenceService, 'persist').mockImplementation(
    notStubbed('narrativeInfluenceService.persist')
  );
  const services: NarrativeToolServices = {
    narrativeStateService,
    pendingNarrativeInfluences,
    narrativeInfluenceService,
    eventLog: createFakeEventLog(),
    transaction: new PassThroughTransactionRunner()
  };

  return { services, stateMethods };
}

function toolNamed(name: string) {
  return defined(
    narrativeRegistry(seedNarrativeState()).tools.find((tool) => tool.name === name),
    `${name} tool`
  );
}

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
  it('registers its tools in declaration order', () => {
    expect(narrativeRegistry(seedNarrativeState()).tools.map((tool) => tool.name)).toEqual([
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
    const seed = seedNarrativeState();
    const { campaignId, eventLog, sessionId } = seed;
    const registry = narrativeRegistry(seed).forSession(seed.session);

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
    const seed = seedNarrativeState();
    const { eventLog, explanations, sessionId, turn } = seed;
    const registry = narrativeRegistry(seed).forSession(seed.session);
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
    const seed = seedNarrativeState();
    const { eventLog, sessionId } = seed;
    const registry = narrativeRegistry(seed).forSession(seed.session);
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
    const seed = seedNarrativeState();
    const { campaign, sessionId } = seed;
    const registry = narrativeRegistry(seed).forSession({ ...campaign, sessionId });
    const relationship = await seedTrustRelationship(registry);

    await expect(
      registry.execute('record_narrative_influence', {
        stateIds: [relationship.id],
        summary: 'The omen redirects the party.'
      })
    ).rejects.toThrow('record_narrative_influence requires turn metadata');
  });

  it('is unavailable without a turn context', async () => {
    const registry = narrativeRegistry(stubbedNarrativeServices().services, {
      turnContextAvailable: false
    }).forSession(fakeSession);

    expect(registry.tools.map((tool) => tool.name)).not.toContain('record_narrative_influence');
    await expect(
      registry.execute('record_narrative_influence', { stateIds: ['rel-1'], summary: 'x' })
    ).rejects.toThrow('Unknown tool: record_narrative_influence');
  });

  it('passes numeric state id 0 as "0" to promote and resolve', async () => {
    const row = narrativeToolOutputs.upsert_relationship_state;
    const { services, stateMethods } = stubbedNarrativeServices();
    const promoteNarrativeState = stateMethods.promoteNarrativeState.mockReturnValue(row);
    const resolveNarrativeState = stateMethods.resolveNarrativeState.mockReturnValue({
      stateType: 'relationship',
      stateId: '0',
      fromStatus: 'active',
      toStatus: 'superseded',
      reasonCode: 'replaced',
      row: { ...row, status: 'superseded' },
      replacementStateId: '0'
    });
    const registry = narrativeRegistry(services).forSession(fakeSession);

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
    const { services, stateMethods } = stubbedNarrativeServices();
    const { upsertRelationshipState } = stateMethods;
    const registry = narrativeRegistry(services).forSession(fakeSession);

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
    const { services, stateMethods } = stubbedNarrativeServices();
    const registry = narrativeRegistry(services).forSession(fakeSession);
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

    for (const method of Object.values(stateMethods)) {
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
