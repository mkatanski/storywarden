import { describe, expect, it } from 'vitest';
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
});
