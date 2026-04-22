import { describe, expect, it } from 'vitest';
import type {
  CadenceCommand,
  CadenceMutationResult,
  CadenceSnapshot,
  ProgressionRecordKind
} from '../../src/cadence/types.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCheckpointService } from '../../src/engine/checkpoints.js';
import { createToolRegistry } from '../../src/engine/tool-registry.js';

function createResolutionStubs() {
  return {
    resolveSave: async () => ({
      kind: 'save' as const,
      profileId: 'stub-save',
      sourceOfResolution: 'rolled' as const,
      rollVisibility: 'public' as const,
      classification: 'failure' as const,
      actorCharacterId: 'stub-actor',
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
    resolveAttack: async () => ({
      kind: 'attack' as const,
      profileId: 'stub-attack',
      sourceOfResolution: 'rolled' as const,
      rollVisibility: 'public' as const,
      classification: 'failure' as const,
      actorCharacterId: 'stub-actor',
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
    resolveContest: async () => ({
      kind: 'contest' as const,
      profileId: 'stub-contest',
      sourceOfResolution: 'rolled' as const,
      rollVisibility: 'public' as const,
      classification: 'failure' as const,
      actorCharacterId: 'stub-actor',
      opponentCharacterId: 'stub-opponent',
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
    resolveCheck: async () => ({
      kind: 'check' as const,
      profileId: 'stub-check',
      sourceOfResolution: 'rolled' as const,
      rollVisibility: 'public' as const,
      classification: 'failure' as const,
      actorCharacterId: 'stub-actor',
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
    getCharacterRuntimeState: async (input: Record<string, unknown>) => ({ input }),
    spendResource: async (input: Record<string, unknown>) => ({ kind: 'spend', input }),
    restoreResource: async (input: Record<string, unknown>) => ({ kind: 'restore', input }),
    setResourceValue: async (input: Record<string, unknown>) => ({ kind: 'set', input })
  };
}

function createEffectStubs() {
  return {
    applyEffect: async (input: Record<string, unknown>) => ({ kind: 'apply', input }),
    removeEffect: async (input: Record<string, unknown>) => ({ kind: 'remove', input }),
    evaluateEffectExpiry: async (input: Record<string, unknown>) => ({ kind: 'evaluate', input }),
    expireEffects: async (input: Record<string, unknown>) => ({ kind: 'expire', input })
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
    getCadenceState: async (): Promise<CadenceSnapshot> => ({
      activeEncounter: null,
      activeTravel: null,
      activeRest: null,
      elapsed: [],
      counters: []
    }),
    executeCadence: async (input: CadenceCommand): Promise<CadenceMutationResult> => ({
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
    })
  };
}

describe('tool registry', () => {
  it('rolls dice deterministically when given a seed', async () => {
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async (label) => checkpoints.save(label, { label }),
      loadCheckpoint: async (checkpointId) => checkpoints.load(checkpointId),
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [
        {
          id: 'pc-1',
          kind: 'player',
          displayName: 'Nim',
          summary: ['Scout']
        }
      ],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
      ...createResourceStubs(),
      resolveSave: async () => ({
        kind: 'save',
        profileId: 'dex-save',
        sourceOfResolution: 'rolled',
        rollVisibility: 'public',
        classification: 'success',
        actorCharacterId: 'pc-1',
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
      resolveAttack: async () => {
        return {
          kind: 'attack',
          profileId: 'longsword',
          sourceOfResolution: 'rolled',
          rollVisibility: 'public',
          classification: 'success',
          actorCharacterId: 'pc-1',
          opponentCharacterId: 'npc-1',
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
      },
      resolveContest: async () => {
        return {
          kind: 'contest',
          profileId: 'grapple',
          sourceOfResolution: 'rolled',
          rollVisibility: 'public',
          classification: 'success',
          actorCharacterId: 'pc-1',
          opponentCharacterId: 'npc-1',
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
      },
      resolveCheck: async () => ({
        kind: 'check',
        profileId: 'stealth',
        sourceOfResolution: 'rolled',
        rollVisibility: 'public',
        classification: 'success',
        actorCharacterId: 'pc-1',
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
        actorCharacterId: 'pc-1',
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
        actorCharacterId: 'pc-1',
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
        actorCharacterId: 'pc-1',
        opponentCharacterId: 'npc-1',
        actor: { source: 'rolled', seed: 9 }
      })
    ).resolves.toMatchObject({
      kind: 'attack',
      classification: 'success'
    });
    await expect(
      registry.execute('resolve_contest', {
        profileId: 'grapple',
        actorCharacterId: 'pc-1',
        opponentCharacterId: 'npc-1',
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
      getCharacterRuntimeState: async (input: Record<string, unknown>) => {
        calls.state.push(input);
        return { input };
      },
      spendResource: async (input: Record<string, unknown>) => {
        calls.spend.push(input);
        return { kind: 'spend', input };
      },
      restoreResource: async (input: Record<string, unknown>) => {
        calls.restore.push(input);
        return { kind: 'restore', input };
      },
      setResourceValue: async (input: Record<string, unknown>) => {
        calls.set.push(input);
        return { kind: 'set', input };
      },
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
      getCharacterRuntimeState: async () => ({ ok: true }),
      spendResource: async () => ({ ok: true }),
      restoreResource: async () => ({ ok: true }),
      setResourceValue: async () => ({ ok: true }),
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

  it('routes effect tools to provided handlers', async () => {
    const calls = {
      apply: [] as Array<Record<string, unknown>>,
      remove: [] as Array<Record<string, unknown>>,
      evaluate: [] as Array<Record<string, unknown>>,
      expire: [] as Array<Record<string, unknown>>
    };
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
      ...createResourceStubs(),
      applyEffect: async (input: Record<string, unknown>) => {
        calls.apply.push(input);
        return { kind: 'apply', input };
      },
      removeEffect: async (input: Record<string, unknown>) => {
        calls.remove.push(input);
        return { kind: 'remove', input };
      },
      evaluateEffectExpiry: async (input: Record<string, unknown>) => {
        calls.evaluate.push(input);
        return { kind: 'evaluate', input };
      },
      expireEffects: async (input: Record<string, unknown>) => {
        calls.expire.push(input);
        return { kind: 'expire', input };
      },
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
      ...createResourceStubs(),
      ...createEffectStubs(),
      applyRecovery: async (input: Record<string, unknown>) => {
        calls.recover.push(input);
        return { kind: 'recover', input };
      },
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
      ...createResourceStubs(),
      ...createEffectStubs(),
      registerNarrativeRef: async (input: Record<string, unknown>) => {
        calls.registerNarrativeRef.push(input);
        return { kind: 'register', input };
      },
      upsertRelationshipState: async (input: Record<string, unknown>) => {
        calls.upsertRelationshipState.push(input);
        return { kind: 'relationship', input };
      },
      recordNarrativeConsequence: async (input: Record<string, unknown>) => {
        calls.recordNarrativeConsequence.push(input);
        return { kind: 'consequence', input };
      },
      advanceNarrativeThread: async (input: Record<string, unknown>) => {
        calls.advanceNarrativeThread.push(input);
        return { kind: 'thread', input };
      },
      promoteNarrativeState: async (input: Record<string, unknown>) => {
        calls.promoteNarrativeState.push(input);
        return { kind: 'promote', input };
      },
      resolveNarrativeState: async (input: Record<string, unknown>) => {
        calls.resolveNarrativeState.push(input);
        return { kind: 'resolve', input };
      },
      listNarrativeState: async () => ({
        relationships: [{ id: 'rel-1' }],
        consequences: [{ id: 'con-1' }],
        threads: [{ id: 'thr-1' }]
      }),
      recordNarrativeInfluence: async (input: Record<string, unknown>) => {
        calls.recordNarrativeInfluence.push(input);
        return { kind: 'influence', input };
      },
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
      ...createResourceStubs(),
      ...createEffectStubs(),
      registerNarrativeRef: async () => ({ ok: true }),
      upsertRelationshipState: async () => ({ ok: true }),
      recordNarrativeConsequence: async () => ({ ok: true }),
      advanceNarrativeThread: async () => ({ ok: true }),
      promoteNarrativeState: async () => ({ ok: true }),
      resolveNarrativeState: async () => ({ ok: true }),
      recordNarrativeInfluence: async () => ({ ok: true }),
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
      ...createResourceStubs(),
      ...createEffectStubs(),
      recordNarrativeInfluence: async () => ({ ok: true }),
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
      ...createResourceStubs(),
      ...createEffectStubs(),
      recordNarrativeInfluence: async (input: Record<string, unknown>) => {
        recordedInputs.push(input);
        return { ok: true };
      },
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
      ...createResourceStubs(),
      ...createEffectStubs(),
      applyRecovery: async () => ({ ok: true }),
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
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
    const registry = createToolRegistry({
      lookupRule: async () => null,
      getCompendiumEntry: async (input) => ({ tool: 'getCompendiumEntry', input }),
      searchCompendium: async (input) => ({ tool: 'searchCompendium', input }),
      getRelatedCompendium: async (input) => ({ tool: 'getRelatedCompendium', input }),
      buildPlayRulesBundle: async (input) => ({ tool: 'buildPlayRulesBundle', input }),
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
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
