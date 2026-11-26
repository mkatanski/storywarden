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
