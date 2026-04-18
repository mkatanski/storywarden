import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCheckpointService } from '../../src/engine/checkpoints.js';
import { createToolRegistry } from '../../src/engine/tool-registry.js';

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
      reloadCharacter: async () => ({ ok: true as const })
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
      reloadCharacter: async () => ({ ok: true as const })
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
      reloadCharacter: async () => ({ ok: true as const })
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
});
