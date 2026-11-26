import { describe, expect, it } from 'vitest';
import * as z from 'zod';
import type {
  CadenceCommand,
  CadenceMutationResult,
  CadenceSnapshot,
  ProgressionRecordKind
} from '../../src/cadence/types.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCheckpointService } from '../../src/engine/checkpoints.js';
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

function createResourceStubs() {
  return {
    getRuntimeState: (input: Record<string, unknown>) =>
      Promise.resolve({
        kind: 'get_runtime_state',
        input
      }),
    getCharacterRuntimeState: (input: Record<string, unknown>) => Promise.resolve({ input }),
    spendSubjectResource: (input: Record<string, unknown>) =>
      Promise.resolve({
        kind: 'spend_subject_resource',
        input
      }),
    spendResource: (input: Record<string, unknown>) => Promise.resolve({ kind: 'spend', input }),
    restoreSubjectResource: (input: Record<string, unknown>) =>
      Promise.resolve({
        kind: 'restore_subject_resource',
        input
      }),
    restoreResource: (input: Record<string, unknown>) =>
      Promise.resolve({ kind: 'restore', input }),
    setSubjectResourceValue: (input: Record<string, unknown>) =>
      Promise.resolve({
        kind: 'set_subject_resource_value',
        input
      }),
    setResourceValue: (input: Record<string, unknown>) => Promise.resolve({ kind: 'set', input })
  };
}

function createEffectStubs() {
  return {
    applySubjectEffect: (input: Record<string, unknown>) =>
      Promise.resolve({
        kind: 'apply_subject_effect',
        input
      }),
    applyEffect: (input: Record<string, unknown>) => Promise.resolve({ kind: 'apply', input }),
    removeEffect: (input: Record<string, unknown>) => Promise.resolve({ kind: 'remove', input }),
    evaluateSubjectEffectExpiry: (input: Record<string, unknown>) =>
      Promise.resolve({
        kind: 'evaluate_subject_effect_expiry',
        input
      }),
    evaluateEffectExpiry: (input: Record<string, unknown>) =>
      Promise.resolve({ kind: 'evaluate', input }),
    expireEffects: (input: Record<string, unknown>) => Promise.resolve({ kind: 'expire', input })
  };
}

function createCollectionStubs() {
  return {
    listOwnedItems: (input: Record<string, unknown>) =>
      Promise.resolve({ kind: 'list_items', input }),
    grantOwnedItem: (input: Record<string, unknown>) =>
      Promise.resolve({ kind: 'grant_item', input }),
    setOwnedItemLocation: (input: Record<string, unknown>) =>
      Promise.resolve({
        kind: 'set_item_location',
        input
      }),
    listPowerState: (input: Record<string, unknown>) =>
      Promise.resolve({ kind: 'list_power', input }),
    preparePower: (input: Record<string, unknown>) =>
      Promise.resolve({ kind: 'prepare_power', input }),
    unpreparePower: (input: Record<string, unknown>) =>
      Promise.resolve({ kind: 'unprepare_power', input })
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
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
      ...createResolutionStubs(),
      ...createEffectStubs(),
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

  it('routes subject-aware runtime state and mutation tools without overloading characterId semantics', async () => {
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      applyRecovery: () => Promise.resolve({ ok: true }),
      ...createResourceStubs(),
      ...createEffectStubs(),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('get_runtime_state', {
        subject: { kind: 'encounter_entity', id: 123 }
      })
    ).resolves.toEqual({
      kind: 'get_runtime_state',
      input: {
        subject: { kind: 'encounter_entity', id: '123' }
      }
    });

    await expect(
      registry.execute('spend_subject_resource', {
        subject: { kind: 'encounter_entity', id: 'wolf-1' },
        resourceId: 'stamina',
        amount: '2',
        reasonCode: 'bite'
      })
    ).resolves.toEqual({
      kind: 'spend_subject_resource',
      input: {
        subject: { kind: 'encounter_entity', id: 'wolf-1' },
        resourceId: 'stamina',
        amount: 2,
        reasonCode: 'bite'
      }
    });

    await expect(
      registry.execute('apply_subject_effect', {
        subject: { kind: 'encounter_entity', id: 'wolf-1' },
        effectId: 'pack_tactics',
        reasonCode: 'spawn'
      })
    ).resolves.toEqual({
      kind: 'apply_subject_effect',
      input: {
        subject: { kind: 'encounter_entity', id: 'wolf-1' },
        effectId: 'pack_tactics',
        reasonCode: 'spawn'
      }
    });
  });

  it('rejects non-character start_rest subjects instead of dropping them', async () => {
    let executed = false;
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
      ...createResolutionStubs(),
      ...createEffectStubs(),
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

  it('rolls dice deterministically when given a seed', async () => {
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
      ...createResolutionStubs()
    });

    const result = await registry.execute('roll_dice', {
      notation: '2d6+1',
      seed: 7
    });

    expect(result).toEqual({
      notation: '2d6+1',
      rolls: [4, 4],
      modifier: 1,
      total: 9
    });
  });

  it('round-trips checkpoints through the database', async () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const checkpoints = createCheckpointService(db);
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: (label) => promiseTry(() => checkpoints.save(label, { label })),
      loadCheckpoint: (checkpointId) => promiseTry(() => checkpoints.load(checkpointId)),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
      ...createResolutionStubs()
    });

    const snapshot = {
      title: 'Ruins',
      round: 2,
      activeNpcIds: ['npc_1']
    };

    const id = checkpoints.save('before-battle', snapshot);

    expect(checkpoints.load(id)).toEqual(snapshot);
    expect(checkpoints.load('missing')).toBeNull();
    expect(
      await registry.execute('load_checkpoint', {
        checkpointId: id
      })
    ).toEqual(snapshot);
  });

  it('routes character tools to provided handlers', async () => {
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () =>
        Promise.resolve([
          {
            id: 'pc-1',
            kind: 'player',
            displayName: 'Nim',
            summary: ['Scout']
          }
        ]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
      ...createResolutionStubs()
    });

    await expect(registry.execute('list_characters', {})).resolves.toEqual([
      {
        id: 'pc-1',
        kind: 'player',
        displayName: 'Nim',
        summary: ['Scout']
      }
    ]);
    await expect(
      registry.execute('export_character_yaml', { characterId: 'pc-1' })
    ).resolves.toEqual({ filePath: '/tmp/pc-1.yaml' });
    await expect(
      registry.execute('reload_character_yaml', { characterId: 'pc-1' })
    ).resolves.toEqual({ ok: true });
  });

  it('routes cadence tools to the provided cadence service', async () => {
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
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
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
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

  it('routes resource tools to provided handlers', async () => {
    const calls = {
      state: [] as Array<Record<string, unknown>>,
      spend: [] as Array<Record<string, unknown>>,
      restore: [] as Array<Record<string, unknown>>,
      set: [] as Array<Record<string, unknown>>
    };
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      getCharacterRuntimeState: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.state.push(input);
          return { input };
        }),
      spendResource: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.spend.push(input);
          return { kind: 'spend', input };
        }),
      restoreResource: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.restore.push(input);
          return { kind: 'restore', input };
        }),
      setResourceValue: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.set.push(input);
          return { kind: 'set', input };
        }),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('get_character_runtime_state', {
        characterId: 123,
        includeHidden: true,
        ignored: 'value'
      })
    ).resolves.toEqual({
      input: {
        characterId: '123'
      }
    });
    expect(calls.state).toEqual([{ characterId: '123' }]);

    await expect(
      registry.execute('spend_resource', {
        characterId: 123,
        resourceId: 456,
        amount: '2',
        reasonCode: '  cast_spell  '
      })
    ).resolves.toEqual({
      kind: 'spend',
      input: {
        characterId: '123',
        resourceId: '456',
        amount: 2,
        reasonCode: 'cast_spell'
      }
    });
    expect(calls.spend).toEqual([
      {
        characterId: '123',
        resourceId: '456',
        amount: 2,
        reasonCode: 'cast_spell'
      }
    ]);

    await expect(
      registry.execute('restore_resource', {
        characterId: 123,
        resourceId: 456,
        amount: '3',
        reasonCode: '  rest '
      })
    ).resolves.toEqual({
      kind: 'restore',
      input: {
        characterId: '123',
        resourceId: '456',
        amount: 3,
        reasonCode: 'rest'
      }
    });
    expect(calls.restore).toEqual([
      {
        characterId: '123',
        resourceId: '456',
        amount: 3,
        reasonCode: 'rest'
      }
    ]);

    await expect(
      registry.execute('set_resource_value', {
        characterId: 123,
        resourceId: 456,
        value: '1',
        reasonCode: ' adjust '
      })
    ).resolves.toEqual({
      kind: 'set',
      input: {
        characterId: '123',
        resourceId: '456',
        value: 1,
        reasonCode: 'adjust'
      }
    });
    expect(calls.set).toEqual([
      {
        characterId: '123',
        resourceId: '456',
        value: 1,
        reasonCode: 'adjust'
      }
    ]);
  });

  it('rejects malformed resource reason codes before dispatching handlers', async () => {
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      getCharacterRuntimeState: () => Promise.resolve({ ok: true }),
      spendResource: () => Promise.resolve({ ok: true }),
      restoreResource: () => Promise.resolve({ ok: true }),
      setResourceValue: () => Promise.resolve({ ok: true }),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('spend_resource', {
        characterId: 'pc-1',
        resourceId: 'stamina',
        amount: '1',
        reasonCode: undefined
      })
    ).rejects.toThrow(/reasonCode must be a non-empty string/);

    await expect(
      registry.execute('set_resource_value', {
        characterId: 'pc-1',
        resourceId: 'stamina',
        value: '1',
        reasonCode: '   '
      })
    ).rejects.toThrow(/reasonCode must be a non-empty string/);
  });

  it('routes owned collection tools to provided handlers', async () => {
    const calls = {
      listItems: [] as Array<Record<string, unknown>>,
      grantItem: [] as Array<Record<string, unknown>>,
      setLocation: [] as Array<Record<string, unknown>>,
      listPower: [] as Array<Record<string, unknown>>,
      preparePower: [] as Array<Record<string, unknown>>,
      unpreparePower: [] as Array<Record<string, unknown>>
    };
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      listOwnedItems: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.listItems.push(input);
          return { kind: 'list_items', input };
        }),
      grantOwnedItem: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.grantItem.push(input);
          return { kind: 'grant_item', input };
        }),
      setOwnedItemLocation: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.setLocation.push(input);
          return { kind: 'set_item_location', input };
        }),
      listPowerState: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.listPower.push(input);
          return { kind: 'list_power', input };
        }),
      preparePower: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.preparePower.push(input);
          return { kind: 'prepare_power', input };
        }),
      unpreparePower: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.unpreparePower.push(input);
          return { kind: 'unprepare_power', input };
        }),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('list_owned_items', {
        owner: { kind: 'character', id: 123 }
      })
    ).resolves.toEqual({
      kind: 'list_items',
      input: {
        owner: { kind: 'character', id: '123' }
      }
    });
    expect(calls.listItems).toEqual([
      {
        owner: { kind: 'character', id: '123' }
      }
    ]);

    await expect(
      registry.execute('grant_owned_item', {
        owner: { kind: 'character', id: 'pc-1' },
        itemRef: { kind: 'item', id: 'chain_mail' },
        quantity: '2'
      })
    ).resolves.toEqual({
      kind: 'grant_item',
      input: {
        owner: { kind: 'character', id: 'pc-1' },
        itemRef: { kind: 'item', id: 'chain_mail' },
        quantity: 2
      }
    });
    expect(calls.grantItem).toEqual([
      {
        owner: { kind: 'character', id: 'pc-1' },
        itemRef: { kind: 'item', id: 'chain_mail' },
        quantity: 2
      }
    ]);

    await expect(
      registry.execute('set_owned_item_location', {
        itemInstanceId: 456,
        location: 'equipped',
        assignmentKey: ' armor '
      })
    ).resolves.toEqual({
      kind: 'set_item_location',
      input: {
        itemInstanceId: '456',
        location: 'equipped',
        assignmentKey: 'armor'
      }
    });
    expect(calls.setLocation).toEqual([
      {
        itemInstanceId: '456',
        location: 'equipped',
        assignmentKey: 'armor'
      }
    ]);

    await expect(
      registry.execute('list_power_state', {
        owner: { kind: 'character', id: 'pc-1' }
      })
    ).resolves.toEqual({
      kind: 'list_power',
      input: {
        owner: { kind: 'character', id: 'pc-1' }
      }
    });
    expect(calls.listPower).toEqual([
      {
        owner: { kind: 'character', id: 'pc-1' }
      }
    ]);

    await expect(
      registry.execute('prepare_power', {
        owner: { kind: 'character', id: 'pc-1' },
        powerRef: { kind: 'spell', id: 'bless' }
      })
    ).resolves.toEqual({
      kind: 'prepare_power',
      input: {
        owner: { kind: 'character', id: 'pc-1' },
        powerRef: { kind: 'spell', id: 'bless' }
      }
    });
    expect(calls.preparePower).toEqual([
      {
        owner: { kind: 'character', id: 'pc-1' },
        powerRef: { kind: 'spell', id: 'bless' }
      }
    ]);

    await expect(
      registry.execute('unprepare_power', {
        owner: { kind: 'character', id: 'pc-1' },
        powerRef: { kind: 'spell', id: 'bless' }
      })
    ).resolves.toEqual({
      kind: 'unprepare_power',
      input: {
        owner: { kind: 'character', id: 'pc-1' },
        powerRef: { kind: 'spell', id: 'bless' }
      }
    });
    expect(calls.unpreparePower).toEqual([
      {
        owner: { kind: 'character', id: 'pc-1' },
        powerRef: { kind: 'spell', id: 'bless' }
      }
    ]);
  });

  it('rejects malformed collection owners before dispatching handlers', async () => {
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createCollectionStubs(),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('list_owned_items', {
        owner: { kind: 'npc', id: 'pc-1' }
      })
    ).rejects.toThrow(/owner.kind must be one of character, encounter_entity/);

    await expect(
      registry.execute('grant_owned_item', {
        owner: { kind: 'character', id: 'pc-1' },
        itemRef: { kind: 'item', id: 'rope' },
        quantity: 0
      })
    ).rejects.toThrow(/quantity must be a positive integer/);
  });

  it('routes encounter entity tools to provided handlers', async () => {
    const calls = {
      instantiate: [] as Array<Record<string, unknown>>,
      remove: [] as Array<Record<string, unknown>>
    };
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      instantiateEncounterEntity: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.instantiate.push(input);
          return { kind: 'instantiate_encounter_entity', input };
        }),
      removeEncounterEntity: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.remove.push(input);
          return { kind: 'remove_encounter_entity', input };
        }),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('instantiate_encounter_entity', {
        encounterId: 123,
        blueprintRef: { kind: 'creature', id: 'wolf' },
        displayNameOverride: ' Hungry Wolf ',
        sideKey: ' foes '
      })
    ).resolves.toEqual({
      kind: 'instantiate_encounter_entity',
      input: {
        encounterId: '123',
        blueprintRef: { kind: 'creature', id: 'wolf' },
        displayNameOverride: 'Hungry Wolf',
        sideKey: 'foes'
      }
    });
    expect(calls.instantiate).toEqual([
      {
        encounterId: '123',
        blueprintRef: { kind: 'creature', id: 'wolf' },
        displayNameOverride: 'Hungry Wolf',
        sideKey: 'foes'
      }
    ]);

    await expect(
      registry.execute('remove_encounter_entity', {
        entityId: 456,
        reasonCode: ' fled '
      })
    ).resolves.toEqual({
      kind: 'remove_encounter_entity',
      input: {
        entityId: '456',
        reasonCode: 'fled'
      }
    });
    expect(calls.remove).toEqual([
      {
        entityId: '456',
        reasonCode: 'fled'
      }
    ]);
  });

  it('routes effect tools to provided handlers', async () => {
    const calls = {
      apply: [] as Array<Record<string, unknown>>,
      remove: [] as Array<Record<string, unknown>>,
      evaluate: [] as Array<Record<string, unknown>>,
      expire: [] as Array<Record<string, unknown>>
    };
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
      applyEffect: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.apply.push(input);
          return { kind: 'apply', input };
        }),
      removeEffect: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.remove.push(input);
          return { kind: 'remove', input };
        }),
      evaluateEffectExpiry: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.evaluate.push(input);
          return { kind: 'evaluate', input };
        }),
      expireEffects: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.expire.push(input);
          return { kind: 'expire', input };
        }),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('apply_effect', {
        characterId: 123,
        effectId: 'watchful_focus',
        reasonCode: '  ability_used  ',
        state: { stacks: 2 }
      })
    ).resolves.toEqual({
      kind: 'apply',
      input: {
        characterId: '123',
        effectId: 'watchful_focus',
        reasonCode: 'ability_used',
        state: { stacks: 2 }
      }
    });
    expect(calls.apply).toEqual([
      {
        characterId: '123',
        effectId: 'watchful_focus',
        reasonCode: 'ability_used',
        state: { stacks: 2 }
      }
    ]);

    await expect(
      registry.execute('remove_effect', {
        effectStateId: 456,
        reasonCode: '  remove_effect  '
      })
    ).resolves.toEqual({
      kind: 'remove',
      input: {
        effectStateId: '456',
        reasonCode: 'remove_effect'
      }
    });
    expect(calls.remove).toEqual([
      {
        effectStateId: '456',
        reasonCode: 'remove_effect'
      }
    ]);

    await expect(
      registry.execute('evaluate_effect_expiry', {
        characterId: 789,
        context: {
          kind: 'step_advanced',
          counter: 'round',
          amount: 3
        },
        ignored: true
      })
    ).resolves.toEqual({
      kind: 'evaluate',
      input: {
        characterId: '789',
        context: {
          kind: 'step_advanced',
          counter: 'round',
          amount: 3
        }
      }
    });
    expect(calls.evaluate).toEqual([
      {
        characterId: '789',
        context: {
          kind: 'step_advanced',
          counter: 'round',
          amount: 3
        }
      }
    ]);

    await expect(
      registry.execute('expire_effects', {
        effectStateIds: [111, 'fx_2'],
        durationUpdates: [
          {
            effectStateId: 222,
            duration: {
              kind: 'elapsed_time',
              unit: 'minute',
              remaining: 1
            }
          }
        ],
        reasonCode: '  expire  '
      })
    ).resolves.toEqual({
      kind: 'expire',
      input: {
        effectStateIds: ['111', 'fx_2'],
        durationUpdates: [
          {
            effectStateId: '222',
            duration: {
              kind: 'elapsed_time',
              unit: 'minute',
              remaining: 1
            }
          }
        ],
        reasonCode: 'expire'
      }
    });
    expect(calls.expire).toEqual([
      {
        effectStateIds: ['111', 'fx_2'],
        durationUpdates: [
          {
            effectStateId: '222',
            duration: {
              kind: 'elapsed_time',
              unit: 'minute',
              remaining: 1
            }
          }
        ],
        reasonCode: 'expire'
      }
    ]);
  });

  it('routes recovery tools to provided handlers', async () => {
    const calls = {
      recover: [] as Array<Record<string, unknown>>
    };
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
      ...createEffectStubs(),
      applyRecovery: (input: Record<string, unknown>) =>
        promiseTry(() => {
          calls.recover.push(input);
          return { kind: 'recover', input };
        }),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('apply_recovery', {
        characterId: 123,
        recoveryId: 'breather',
        context: {
          elapsed: {
            unit: 'minute',
            amount: 10
          },
          interrupted: false
        },
        reasonCode: '  downtime  '
      })
    ).resolves.toEqual({
      kind: 'recover',
      input: {
        characterId: '123',
        recoveryId: 'breather',
        context: {
          elapsed: {
            unit: 'minute',
            amount: 10
          },
          interrupted: false
        },
        reasonCode: 'downtime'
      }
    });
    expect(calls.recover).toEqual([
      {
        characterId: '123',
        recoveryId: 'breather',
        context: {
          elapsed: {
            unit: 'minute',
            amount: 10
          },
          interrupted: false
        },
        reasonCode: 'downtime'
      }
    ]);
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
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
      ...createEffectStubs(),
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
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
      ...createEffectStubs(),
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
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
      ...createEffectStubs(),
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
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
      ...createEffectStubs(),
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

  it('rejects omitted recovery ids before dispatching handlers', async () => {
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
      ...createEffectStubs(),
      applyRecovery: () => Promise.resolve({ ok: true }),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('apply_recovery', {
        context: {
          elapsed: {
            unit: 'minute',
            amount: 10
          },
          interrupted: false
        },
        reasonCode: 'downtime'
      })
    ).rejects.toThrow(/characterId must be a non-empty string/);

    await expect(
      registry.execute('apply_recovery', {
        characterId: 'pc-1',
        context: {
          elapsed: {
            unit: 'minute',
            amount: 10
          },
          interrupted: false
        },
        reasonCode: 'downtime'
      })
    ).rejects.toThrow(/recoveryId must be a non-empty string/);
  });

  it('rejects malformed effect reason codes before dispatching handlers', async () => {
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
      ...createEffectStubs(),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('apply_effect', {
        characterId: 'pc-1',
        effectId: 'watchful_focus',
        reasonCode: '   '
      })
    ).rejects.toThrow(/reasonCode must be a non-empty string/);

    await expect(
      registry.execute('remove_effect', {
        effectStateId: 'fx-1',
        reasonCode: undefined
      })
    ).rejects.toThrow(/reasonCode must be a non-empty string/);

    await expect(
      registry.execute('expire_effects', {
        effectStateIds: ['fx-1'],
        durationUpdates: [],
        reasonCode: ' '
      })
    ).rejects.toThrow(/reasonCode must be a non-empty string/);
  });

  it('rejects missing effect-state ids before dispatching handlers', async () => {
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
      ...createEffectStubs(),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('remove_effect', {
        reasonCode: 'remove'
      })
    ).rejects.toThrow(/effectStateId must be a non-empty string/);

    await expect(
      registry.execute('expire_effects', {
        effectStateIds: [undefined],
        durationUpdates: [],
        reasonCode: 'expire'
      })
    ).rejects.toThrow(/effectStateIds\[0\] must be a non-empty string/);

    await expect(
      registry.execute('expire_effects', {
        effectStateIds: ['fx-1'],
        durationUpdates: [
          {
            duration: {
              kind: 'indefinite'
            }
          }
        ],
        reasonCode: 'expire'
      })
    ).rejects.toThrow(/durationUpdates\[0\]\.effectStateId must be a non-empty string/);
  });

  it('rejects malformed effect expiry payloads before dispatching handlers', async () => {
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
      ...createEffectStubs(),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('evaluate_effect_expiry', {
        characterId: 'pc-1',
        context: {
          kind: 'elapsed_time',
          unit: 'minute',
          amount: 0
        }
      })
    ).rejects.toThrow(/Invalid effect expiry context/);

    await expect(
      registry.execute('expire_effects', {
        effectStateIds: ['fx-1'],
        durationUpdates: [
          {
            effectStateId: 'fx-1',
            duration: {
              kind: 'elapsed_time',
              unit: 'minute',
              remaining: 0
            }
          }
        ],
        reasonCode: 'expire'
      })
    ).rejects.toThrow(/Invalid runtime duration/);
  });

  it('rejects duplicate normalized duration updates before validating a later duplicate duration payload', async () => {
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResourceStubs(),
      ...createEffectStubs(),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('expire_effects', {
        effectStateIds: ['fx-1'],
        durationUpdates: [
          {
            effectStateId: 'fx-1',
            duration: {
              kind: 'elapsed_time',
              unit: 'minute',
              remaining: 1
            }
          },
          {
            effectStateId: '  fx-1  ',
            duration: {
              kind: 'elapsed_time',
              unit: 'minute',
              remaining: 0
            }
          }
        ],
        reasonCode: 'expire'
      })
    ).rejects.toThrow(/Duplicate duration update/);
  });

  it('routes compendium entry lookup, search, related traversal, and play bundles', async () => {
    const registry = createLegacyToolRegistry({
      lookupRule: () => Promise.resolve(null),
      getCompendiumEntry: (input) => Promise.resolve({ tool: 'getCompendiumEntry', input }),
      searchCompendium: (input) => Promise.resolve({ tool: 'searchCompendium', input }),
      getRelatedCompendium: (input) => Promise.resolve({ tool: 'getRelatedCompendium', input }),
      buildPlayRulesBundle: (input) => Promise.resolve({ tool: 'buildPlayRulesBundle', input }),
      loadScene: () =>
        Promise.resolve({
          title: 'Ruins',
          round: 0,
          locationId: 'ruins',
          summary: '',
          activeNpcIds: [],
          openThreads: []
        }),
      saveScene: () => Promise.resolve(undefined),
      saveCheckpoint: () => Promise.resolve('cp_1'),
      loadCheckpoint: () => Promise.resolve(null),
      listCharacters: () => Promise.resolve([]),
      exportCharacter: () => Promise.resolve({ filePath: '/tmp/pc.yaml' }),
      reloadCharacter: () => Promise.resolve({ ok: true as const }),
      ...createResolutionStubs()
    });

    await expect(
      registry.execute('get_compendium_entry', {
        kind: 'spell',
        idOrName: 'Ember Dart'
      })
    ).resolves.toEqual({
      tool: 'getCompendiumEntry',
      input: { kind: 'spell', idOrName: 'Ember Dart' }
    });

    await expect(
      registry.execute('search_compendium', {
        kind: 'spell',
        query: 'fire',
        filters: [{ key: 'level', equals: 1 }]
      })
    ).resolves.toEqual({
      tool: 'searchCompendium',
      input: {
        kind: 'spell',
        query: 'fire',
        filters: [{ key: 'level', equals: 1 }]
      }
    });

    await expect(
      registry.execute('get_related_compendium', {
        ref: { kind: 'class', id: 'mage' },
        direction: 'reverse',
        relationshipKinds: ['available_to'],
        targetKinds: ['spell'],
        limit: 3
      })
    ).resolves.toEqual({
      tool: 'getRelatedCompendium',
      input: {
        ref: { kind: 'class', id: 'mage' },
        direction: 'reverse',
        relationshipKinds: ['available_to'],
        targetKinds: ['spell'],
        limit: 3
      }
    });

    await expect(
      registry.execute('build_play_rules_bundle', {
        recipeId: 'spell_use',
        focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
      })
    ).resolves.toEqual({
      tool: 'buildPlayRulesBundle',
      input: {
        recipeId: 'spell_use',
        focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
      }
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
