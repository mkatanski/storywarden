import { describe, expect, it } from 'vitest';
import * as z from 'zod';
import type {
  CadenceCommand,
  CadenceMutationResult,
  CadenceSnapshot,
  ProgressionRecordKind
} from '../../src/cadence/types.js';
import { bridgeToolRegistries, createLegacyToolRegistry } from '../../src/engine/tool-registry.js';
import { promiseTry } from '../../src/core/promise-try.js';
import type { ToolRegistry } from '../../src/tools/registry.js';

function createResolutionStubs() {
  return {
    resolveSave: () =>
      Promise.resolve({
        kind: 'save' as const,
        profileId: 'stub-save',
        sourceOfResolution: 'rolled' as const,
        rollVisibility: 'public' as const,
        classification: 'failure' as const,
        actorSubject: { kind: 'character' as const, id: 'stub-actor' },
        rolls: [],
        modifiers: [],
        total: 0,
        target: {
          kind: 'dc' as const,
          value: 10,
          visibility: 'public' as const
        },
        specialFlags: []
      }),
    resolveAttack: () =>
      Promise.resolve({
        kind: 'attack' as const,
        profileId: 'stub-attack',
        sourceOfResolution: 'rolled' as const,
        rollVisibility: 'public' as const,
        classification: 'failure' as const,
        actorSubject: { kind: 'character' as const, id: 'stub-actor' },
        rolls: [],
        modifiers: [],
        total: 0,
        target: {
          kind: 'armor_class' as const,
          value: 10,
          visibility: 'public' as const
        },
        specialFlags: []
      }),
    resolveContest: () =>
      Promise.resolve({
        kind: 'contest' as const,
        profileId: 'stub-contest',
        sourceOfResolution: 'rolled' as const,
        rollVisibility: 'public' as const,
        classification: 'failure' as const,
        actorSubject: { kind: 'character' as const, id: 'stub-actor' },
        opponentSubject: { kind: 'encounter_entity' as const, id: 'stub-opponent' },
        rolls: [],
        modifiers: [],
        opponentModifiers: [],
        total: 0,
        target: {
          kind: 'opposed_total' as const,
          participant: 'opponent' as const,
          value: 10,
          visibility: 'public' as const
        },
        specialFlags: []
      }),
    resolveCheck: () =>
      Promise.resolve({
        kind: 'check' as const,
        profileId: 'stub-check',
        sourceOfResolution: 'rolled' as const,
        rollVisibility: 'public' as const,
        classification: 'failure' as const,
        actorSubject: { kind: 'character' as const, id: 'stub-actor' },
        rolls: [],
        modifiers: [],
        total: 0,
        target: {
          kind: 'dc' as const,
          value: 10,
          visibility: 'public' as const
        },
        specialFlags: []
      })
  };
}

function createCadenceStubs() {
  const toCommittedKind = (kind: CadenceCommand['kind']): ProgressionRecordKind => {
    switch (kind) {
      case 'start_combat':
        return 'combat_started';
      case 'end_combat':
        return 'combat_ended';
      case 'add_combatant':
        return 'combatant_added';
      case 'remove_combatant':
        return 'combatant_removed';
      case 'set_initiative_order':
        return 'initiative_order_set';
      case 'advance_round':
        return 'round_advanced';
      case 'start_combat_turn':
        return 'turn_started';
      case 'end_combat_turn':
        return 'turn_ended';
      case 'consume_action_slot':
        return 'action_slot_consumed';
      case 'advance_time':
        return 'time_advanced';
      case 'set_travel_pace':
        return 'travel_pace_set';
      case 'start_rest':
        return 'rest_started';
      case 'complete_rest':
        return 'rest_completed';
      case 'interrupt_rest':
        return 'rest_interrupted';
    }
  };

  return {
    getCadenceState: (): Promise<CadenceSnapshot> =>
      Promise.resolve({
        activeEncounter: null,
        activeTravel: null,
        activeRest: null,
        elapsed: [],
        counters: []
      }),
    executeCadence: (input: CadenceCommand): Promise<CadenceMutationResult> =>
      promiseTry(() => ({
        ok: true as const,
        cadence: {
          activeEncounter: null,
          activeTravel: null,
          activeRest: null,
          elapsed: [],
          counters: []
        },
        committedRecords: [
          {
            id: 'rec_1',
            kind: toCommittedKind(input.kind),
            scopeType: 'session' as const,
            scopeId: 'session_1'
          }
        ],
        derivedContexts: []
      }))
  };
}

describe('tool registry', () => {
  it('normalizes start_rest subjects without legacy characterIds', async () => {
    let cadenceInput: CadenceCommand | null = null;
    const registry = createLegacyToolRegistry({
      ...createResolutionStubs(),
      getCadenceState: () =>
        Promise.resolve({
          activeEncounter: null,
          activeTravel: null,
          activeRest: null,
          elapsed: [],
          counters: []
        }),
      executeCadence: (input) =>
        promiseTry(() => {
          cadenceInput = input;
          return {
            ok: true as const,
            cadence: {
              activeEncounter: null,
              activeTravel: null,
              activeRest: null,
              elapsed: [],
              counters: []
            },
            committedRecords: [
              {
                id: 'rec_1',
                kind: 'rest_started',
                scopeType: 'session' as const,
                scopeId: 'session_1'
              }
            ],
            derivedContexts: []
          };
        })
    });

    await registry.execute('start_rest', {
      restStateId: 'rest_1',
      restKindId: 'breather',
      subjects: [{ kind: 'character', id: 'pc-1' }]
    });

    expect(cadenceInput).toEqual({
      kind: 'start_rest',
      restStateId: 'rest_1',
      restKindId: 'breather',
      subjects: [{ kind: 'character', id: 'pc-1' }]
    });
  });

  it('rejects non-character start_rest subjects instead of dropping them', async () => {
    let executed = false;
    const registry = createLegacyToolRegistry({
      ...createResolutionStubs(),
      getCadenceState: () =>
        Promise.resolve({
          activeEncounter: null,
          activeTravel: null,
          activeRest: null,
          elapsed: [],
          counters: []
        }),
      executeCadence: () =>
        promiseTry(() => {
          executed = true;
          return {
            ok: true as const,
            cadence: {
              activeEncounter: null,
              activeTravel: null,
              activeRest: null,
              elapsed: [],
              counters: []
            },
            committedRecords: [],
            derivedContexts: []
          };
        })
    });

    await expect(
      registry.execute('start_rest', {
        restKindId: 'breather',
        subjects: [{ kind: 'encounter_entity', id: 'npc-1' }]
      })
    ).rejects.toThrow(/character subject/i);
    expect(executed).toBe(false);
  });

  it('routes cadence tools to the provided cadence service', async () => {
    const registry = createLegacyToolRegistry({
      ...createResolutionStubs(),
      ...createCadenceStubs()
    });

    await expect(registry.execute('get_cadence_state', {})).resolves.toEqual({
      activeEncounter: null,
      activeTravel: null,
      activeRest: null,
      elapsed: [],
      counters: []
    });
    await expect(
      registry.execute('advance_time', {
        unit: 'minute',
        amount: 10
      })
    ).resolves.toEqual(
      expect.objectContaining({
        ok: true,
        committedRecords: [
          expect.objectContaining({
            kind: 'time_advanced'
          })
        ]
      })
    );
  });

  it('routes resolution tools to provided handlers', async () => {
    const registry = createLegacyToolRegistry({
      resolveSave: () =>
        Promise.resolve({
          kind: 'save',
          profileId: 'dex-save',
          sourceOfResolution: 'rolled',
          rollVisibility: 'public',
          classification: 'success',
          actorSubject: { kind: 'character', id: 'pc-1' },
          rolls: [],
          modifiers: [],
          total: 14,
          target: {
            kind: 'dc',
            value: 12,
            visibility: 'public'
          },
          specialFlags: []
        }),
      resolveAttack: () =>
        promiseTry(() => {
          return {
            kind: 'attack',
            profileId: 'longsword',
            sourceOfResolution: 'rolled',
            rollVisibility: 'public',
            classification: 'success',
            actorSubject: { kind: 'character', id: 'pc-1' },
            opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
            rolls: [],
            modifiers: [],
            total: 17,
            target: {
              kind: 'armor_class',
              value: 15,
              visibility: 'public'
            },
            specialFlags: []
          };
        }),
      resolveContest: () =>
        promiseTry(() => {
          return {
            kind: 'contest',
            profileId: 'grapple',
            sourceOfResolution: 'rolled',
            rollVisibility: 'public',
            classification: 'success',
            actorSubject: { kind: 'character', id: 'pc-1' },
            opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
            rolls: [],
            modifiers: [],
            opponentModifiers: [],
            total: 16,
            target: {
              kind: 'opposed_total',
              participant: 'opponent',
              value: 13,
              visibility: 'public'
            },
            specialFlags: []
          };
        }),
      resolveCheck: () =>
        Promise.resolve({
          kind: 'check',
          profileId: 'stealth',
          sourceOfResolution: 'rolled',
          rollVisibility: 'public',
          classification: 'success',
          actorSubject: { kind: 'character', id: 'pc-1' },
          rolls: [],
          modifiers: [],
          total: 15,
          target: {
            kind: 'dc',
            value: 10,
            visibility: 'public'
          },
          specialFlags: []
        })
    });

    await expect(
      registry.execute('resolve_check', {
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: { source: 'rolled', seed: 7 },
        target: { kind: 'dc', value: 10, visibility: 'public' }
      })
    ).resolves.toMatchObject({
      kind: 'check',
      classification: 'success'
    });
    await expect(
      registry.execute('resolve_save', {
        profileId: 'dex-save',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: { source: 'rolled', seed: 8 },
        target: { kind: 'dc', value: 12, visibility: 'public' }
      })
    ).resolves.toMatchObject({
      kind: 'save',
      classification: 'success'
    });
    await expect(
      registry.execute('resolve_attack', {
        profileId: 'longsword',
        actorSubject: { kind: 'character', id: 'pc-1' },
        opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
        actor: { source: 'rolled', seed: 9 }
      })
    ).resolves.toMatchObject({
      kind: 'attack',
      classification: 'success'
    });
    await expect(
      registry.execute('resolve_contest', {
        profileId: 'grapple',
        actorSubject: { kind: 'character', id: 'pc-1' },
        opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
        actor: { source: 'rolled', seed: 10 },
        opponent: { source: 'rolled', seed: 11 }
      })
    ).resolves.toMatchObject({
      kind: 'contest',
      classification: 'success'
    });
  });

  it('routes narrative tools to provided handlers', async () => {
    const calls = {
      registerNarrativeRef: [] as Array<Record<string, unknown>>,
      upsertRelationshipState: [] as Array<Record<string, unknown>>,
      recordNarrativeConsequence: [] as Array<Record<string, unknown>>,
      advanceNarrativeThread: [] as Array<Record<string, unknown>>,
      promoteNarrativeState: [] as Array<Record<string, unknown>>,
      resolveNarrativeState: [] as Array<Record<string, unknown>>,
      recordNarrativeInfluence: [] as Array<Record<string, unknown>>
    };
    const registry = createLegacyToolRegistry({
      registerNarrativeRef: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.registerNarrativeRef.push(input);
          return { kind: 'register', input };
        }),
      upsertRelationshipState: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.upsertRelationshipState.push(input);
          return { kind: 'relationship', input };
        }),
      recordNarrativeConsequence: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.recordNarrativeConsequence.push(input);
          return { kind: 'consequence', input };
        }),
      advanceNarrativeThread: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.advanceNarrativeThread.push(input);
          return { kind: 'thread', input };
        }),
      promoteNarrativeState: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.promoteNarrativeState.push(input);
          return { kind: 'promote', input };
        }),
      resolveNarrativeState: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.resolveNarrativeState.push(input);
          return { kind: 'resolve', input };
        }),
      listNarrativeState: () =>
        Promise.resolve({
          relationships: [{ id: 'rel-1' }],
          consequences: [{ id: 'con-1' }],
          threads: [{ id: 'thr-1' }]
        }),
      recordNarrativeInfluence: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.recordNarrativeInfluence.push(input);
          return { kind: 'influence', input };
        }),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('register_narrative_ref', {
        refKind: 'npc',
        refId: 123,
        displayName: 'The Seer',
        metadata: { title: 'oracle' }
      })
    ).resolves.toEqual({
      kind: 'register',
      input: {
        refKind: 'npc',
        refId: '123',
        displayName: 'The Seer',
        metadata: { title: 'oracle' }
      }
    });
    await expect(
      registry.execute('upsert_relationship_state', {
        kind: 'fated_bond',
        source: {
          kind: 'npc',
          id: 123
        },
        target: {
          kind: 'location',
          id: 'sanctum'
        },
        summary: 'The seer is tied to the sanctum.'
      })
    ).resolves.toEqual({
      kind: 'relationship',
      input: {
        kind: 'fated_bond',
        source: {
          kind: 'npc',
          id: '123'
        },
        target: {
          kind: 'location',
          id: 'sanctum'
        },
        summary: 'The seer is tied to the sanctum.'
      }
    });
    await expect(
      registry.execute('record_narrative_consequence', {
        kind: 'omens',
        subject: {
          kind: 'npc',
          id: 'seer'
        },
        target: {
          kind: 'location',
          id: 456
        },
        scope: 'scene',
        summary: 'Ash drifts across the threshold.',
        detail: {
          clue: 'smoke in the water'
        }
      })
    ).resolves.toEqual({
      kind: 'consequence',
      input: {
        kind: 'omens',
        subject: {
          kind: 'npc',
          id: 'seer'
        },
        target: {
          kind: 'location',
          id: '456'
        },
        scope: 'scene',
        summary: 'Ash drifts across the threshold.',
        detail: {
          clue: 'smoke in the water'
        }
      }
    });
    await expect(
      registry.execute('advance_narrative_thread', {
        threadId: 789,
        kind: 'search_party',
        title: 'Search the sanctum',
        subject: {
          kind: 'npc',
          id: 'seer'
        },
        target: {
          kind: 'location',
          id: 'sanctum'
        },
        summary: 'The party prepares to search the sanctum.'
      })
    ).resolves.toEqual({
      kind: 'thread',
      input: {
        threadId: '789',
        kind: 'search_party',
        title: 'Search the sanctum',
        subject: {
          kind: 'npc',
          id: 'seer'
        },
        target: {
          kind: 'location',
          id: 'sanctum'
        },
        summary: 'The party prepares to search the sanctum.'
      }
    });
    await expect(
      registry.execute('promote_narrative_state', {
        stateType: 'thread',
        stateId: 789,
        promotion: 'mechanical_candidate'
      })
    ).resolves.toEqual({
      kind: 'promote',
      input: {
        stateType: 'thread',
        stateId: '789',
        promotion: 'mechanical_candidate'
      }
    });
    await expect(
      registry.execute('resolve_narrative_state', {
        stateType: 'consequence',
        stateId: 321,
        terminalStatus: 'resolved',
        reasonCode: '  resolved  ',
        replacementStateId: 'replacement-1'
      })
    ).resolves.toEqual({
      kind: 'resolve',
      input: {
        stateType: 'consequence',
        stateId: '321',
        terminalStatus: 'resolved',
        reasonCode: 'resolved',
        replacementStateId: 'replacement-1'
      }
    });
    await expect(registry.execute('list_narrative_state', {})).resolves.toEqual({
      relationships: [{ id: 'rel-1' }],
      consequences: [{ id: 'con-1' }],
      threads: [{ id: 'thr-1' }]
    });
    await expect(
      registry.execute('record_narrative_influence', {
        stateIds: [111, 'state-2'],
        outcomeEventId: '456',
        summary: 'The omen redirects the party.'
      })
    ).resolves.toEqual({
      kind: 'influence',
      input: {
        stateIds: ['111', 'state-2'],
        outcomeEventId: 456,
        summary: 'The omen redirects the party.'
      }
    });

    expect(calls.registerNarrativeRef).toEqual([
      {
        refKind: 'npc',
        refId: '123',
        displayName: 'The Seer',
        metadata: { title: 'oracle' }
      }
    ]);
    expect(calls.recordNarrativeInfluence).toEqual([
      {
        stateIds: ['111', 'state-2'],
        outcomeEventId: 456,
        summary: 'The omen redirects the party.'
      }
    ]);
  });

  it('rejects invalid narrative enum values before dispatching handlers', async () => {
    const registry = createLegacyToolRegistry({
      registerNarrativeRef: () => Promise.resolve({ ok: true }),
      upsertRelationshipState: () => Promise.resolve({ ok: true }),
      recordNarrativeConsequence: () => Promise.resolve({ ok: true }),
      advanceNarrativeThread: () => Promise.resolve({ ok: true }),
      promoteNarrativeState: () => Promise.resolve({ ok: true }),
      resolveNarrativeState: () => Promise.resolve({ ok: true }),
      recordNarrativeInfluence: () => Promise.resolve({ ok: true }),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('register_narrative_ref', {
        refKind: 'campaign',
        refId: 'seer',
        displayName: 'The Seer'
      })
    ).rejects.toThrow(/refKind must be one of npc, location/);

    await expect(
      registry.execute('upsert_relationship_state', {
        kind: 'fated_bond',
        source: {
          kind: 'npc',
          id: 'seer'
        },
        target: {
          kind: 'location',
          id: 'sanctum'
        },
        summary: 'The seer is tied to the sanctum.',
        visibility: 'hidden'
      })
    ).rejects.toThrow(/visibility must be one of public, gm_hidden, owner_audit, reveal_later/);

    await expect(
      registry.execute('upsert_relationship_state', {
        kind: 'fated_bond',
        source: {
          kind: 'npc',
          id: 'seer'
        },
        target: {
          kind: 'location',
          id: 'sanctum'
        },
        summary: 'The seer is tied to the sanctum.',
        promotion: 'legendary'
      })
    ).rejects.toThrow(/promotion must be one of none, gm_context, mechanical_candidate/);

    await expect(
      registry.execute('record_narrative_consequence', {
        kind: 'omens',
        subject: {
          kind: 'npc',
          id: 'seer'
        },
        target: {
          kind: 'location',
          id: 'sanctum'
        },
        scope: 'chapter',
        summary: 'Ash drifts across the threshold.',
        detail: {
          clue: 'smoke in the water'
        }
      })
    ).rejects.toThrow(/scope must be one of scene, session, campaign/);

    await expect(
      registry.execute('advance_narrative_thread', {
        kind: 'search_party',
        title: 'Search the sanctum',
        summary: 'The party prepares to search the sanctum.',
        nextStatus: 'resolved'
      })
    ).rejects.toThrow(/nextStatus must be one of open, advanced/);

    await expect(
      registry.execute('promote_narrative_state', {
        stateType: 'story',
        stateId: 'thr-1',
        promotion: 'mechanical_candidate'
      })
    ).rejects.toThrow(/stateType must be one of relationship, consequence, thread/);

    await expect(
      registry.execute('resolve_narrative_state', {
        stateType: 'thread',
        stateId: 'thr-1',
        terminalStatus: 'finished',
        reasonCode: 'resolved'
      })
    ).rejects.toThrow(/terminalStatus must be one of retired, superseded, resolved, closed/);

    await expect(
      registry.execute('record_narrative_influence', {
        stateIds: [],
        outcomeEventId: 1,
        summary: 'The omen redirects the party.'
      })
    ).rejects.toThrow(/stateIds must be a non-empty string/);
  });

  it('rejects malformed narrative influence state ids before dispatching handlers', async () => {
    const registry = createLegacyToolRegistry({
      recordNarrativeInfluence: () => Promise.resolve({ ok: true }),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('record_narrative_influence', {
        stateIds: [undefined],
        outcomeEventId: 1,
        summary: 'The omen redirects the party.'
      })
    ).rejects.toThrow(/stateIds\[0\] must be a non-empty string/);
  });

  it('accepts deferred narrative influence records without a guessed outcome event id', async () => {
    const recordedInputs: Array<Record<string, unknown>> = [];
    const registry = createLegacyToolRegistry({
      recordNarrativeInfluence: (input: Record<string, unknown>) =>
        promiseTry(() => {
          recordedInputs.push(input);
          return { ok: true };
        }),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('record_narrative_influence', {
        stateIds: ['rel-1'],
        summary: 'The omen redirects the party.'
      })
    ).resolves.toEqual({ ok: true });

    expect(recordedInputs).toHaveLength(1);
    expect(recordedInputs[0]).toMatchObject({
      stateIds: ['rel-1'],
      summary: 'The omen redirects the party.'
    });
    expect(recordedInputs[0]).not.toHaveProperty('outcomeEventId');
  });
});

describe('bridgeToolRegistries', () => {
  const next: ToolRegistry = {
    tools: [
      {
        name: 'migrated_tool',
        description: 'Already in the tool table.',
        input: z.object({}),
        output: z.object({}),
        invoke: () => Promise.resolve({ from: 'next' })
      }
    ],
    execute: (name, input) => Promise.resolve({ from: 'next', name, input })
  };
  const legacy = {
    execute: (name: string, input: Record<string, unknown>) =>
      Promise.resolve({ from: 'legacy', name, input })
  };

  it('lists only the tools of the new registry', () => {
    expect(bridgeToolRegistries(next, legacy).tools).toBe(next.tools);
  });

  it('routes migrated tools to the new registry and the rest to the legacy one', async () => {
    const bridge = bridgeToolRegistries(next, legacy);

    await expect(bridge.execute('migrated_tool', { a: 1 })).resolves.toEqual({
      from: 'next',
      name: 'migrated_tool',
      input: { a: 1 }
    });
    await expect(bridge.execute('roll_dice', { notation: 'd6' })).resolves.toEqual({
      from: 'legacy',
      name: 'roll_dice',
      input: { notation: 'd6' }
    });
  });

  it('rejects non-object input for legacy tools', async () => {
    const bridge = bridgeToolRegistries(next, legacy);

    await expect(bridge.execute('roll_dice', 'd6')).rejects.toThrow(
      'Invalid arguments for tool roll_dice: expected an object'
    );
    await expect(bridge.execute('roll_dice', ['d6'])).rejects.toThrow(
      'Invalid arguments for tool roll_dice: expected an object'
    );
  });
});
