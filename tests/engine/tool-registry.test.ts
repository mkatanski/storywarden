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
      loadCheckpoint: async () => null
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
      loadCheckpoint: async (checkpointId) => checkpoints.load(checkpointId)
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
});
