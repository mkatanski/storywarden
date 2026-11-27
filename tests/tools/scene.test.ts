import { describe, it, vi } from 'vitest';
import { expect } from '../support/expect.js';
import type { SceneState } from '#domains/campaign/sessions/types.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { SqliteCheckpointService } from '#domains/campaign/checkpoints.js';
import { createToolRegistry } from '#tools/registry.js';
import { SceneTools, type SceneToolsDeps } from '#tools/scene.js';
import { DEFAULT_SCENE_STATE } from '#domains/campaign/sessions/support.js';
import { createFakeEventLog } from './support/fake-tool-context.js';

const ruins: SceneState = {
  locationId: 'ruins',
  title: 'Ruins',
  summary: 'Broken pillars.',
  activeNpcIds: [],
  openThreads: [],
  round: 0
};

function createSceneStore(initial: SceneState | null) {
  let scene = initial;

  return {
    getSceneState: vi.fn(() => scene),
    setSceneState: vi.fn((_sessionId: string, next: SceneState) => {
      scene = next;
    })
  };
}

function notStubbed(path: string): () => never {
  return () => {
    throw new Error(`fake SceneToolsDeps: ${path} not stubbed`);
  };
}

function setup(overrides: Partial<SceneToolsDeps> = {}) {
  const eventLog = createFakeEventLog();
  const tools = new SceneTools({
    sessionId: 'session-1',
    sessions: {
      getSceneState: notStubbed('sessions.getSceneState'),
      setSceneState: notStubbed('sessions.setSceneState')
    },
    eventLog,
    checkpoints: { load: notStubbed('checkpoints.load') },
    saveCheckpoint: notStubbed('saveCheckpoint'),
    ...overrides
  });

  return { eventLog, registry: createToolRegistry([tools]) };
}

describe('scene tools', () => {
  it('registers its tools in declaration order', () => {
    expect(setup().registry.tools.map((tool) => tool.name)).toEqual([
      'get_scene_state',
      'update_scene_state',
      'save_checkpoint',
      'load_checkpoint'
    ]);
  });

  it('loads the persisted scene or the default one', async () => {
    await expect(
      setup({ sessions: createSceneStore(ruins) }).registry.execute('get_scene_state', {})
    ).resolves.toEqual(ruins);
    await expect(
      setup({ sessions: createSceneStore(null) }).registry.execute('get_scene_state', {})
    ).resolves.toEqual(DEFAULT_SCENE_STATE);
  });

  it('returns the saved scene from update_scene_state', async () => {
    const sessions = createSceneStore(ruins);
    const { eventLog, registry } = setup({ sessions });
    const expected = { ...ruins, title: 'Flooded Ruins', round: 1 };

    await expect(
      registry.execute('update_scene_state', { title: ' Flooded Ruins ', round: 1 })
    ).resolves.toEqual({ ok: true, scene: expected });
    expect(sessions.setSceneState).toHaveBeenCalledWith('session-1', expected);
    expect(eventLog.events).toEqual([
      {
        sessionId: 'session-1',
        kind: 'scene_updated',
        payload: expected,
        visibility: undefined,
        metadata: undefined
      }
    ]);
  });

  it('saves a checkpoint through the session', async () => {
    const saveCheckpoint = vi.fn(() => Promise.resolve('cp_1'));
    const { registry } = setup({ saveCheckpoint });

    await expect(registry.execute('save_checkpoint', { label: ' before boss ' })).resolves.toEqual({
      checkpointId: 'cp_1'
    });
    expect(saveCheckpoint).toHaveBeenCalledWith('before boss');
  });

  it('rejects a whitespace-only checkpoint label', async () => {
    const saveCheckpoint = vi.fn(() => Promise.resolve('cp_1'));
    const { registry } = setup({ saveCheckpoint });

    await expect(registry.execute('save_checkpoint', { label: '   ' })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool save_checkpoint: /
    );
    expect(saveCheckpoint).not.toHaveBeenCalled();
  });

  it('round-trips checkpoints through the database', async () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const checkpoints = new SqliteCheckpointService(db);
    const { registry } = setup({ checkpoints });
    const snapshot = {
      party: [],
      recap: 'They rested.',
      recentDialogue: ['GM> Dawn.'],
      scene: ruins
    };
    const checkpointId = checkpoints.save('before-battle', snapshot);

    await expect(registry.execute('load_checkpoint', { checkpointId })).resolves.toEqual({
      checkpoint: snapshot
    });
    await expect(registry.execute('load_checkpoint', { checkpointId: 'missing' })).resolves.toEqual(
      { checkpoint: null }
    );
  });

  it('rejects a stored checkpoint that does not match the snapshot schema', async () => {
    const load = vi.fn(() => ({ recap: 'Only a recap.' }));
    const { registry } = setup({ checkpoints: { load } });

    await expect(registry.execute('load_checkpoint', { checkpointId: 'cp_1' })).rejects.toThrow(
      'Invalid checkpoint snapshot: cp_1'
    );
  });

  it('ignores an id alias for load_checkpoint', async () => {
    const load = vi.fn(() => null);
    const { registry } = setup({ checkpoints: { load } });

    await expect(registry.execute('load_checkpoint', { id: 'cp_1' })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool load_checkpoint: /
    );
    expect(load).not.toHaveBeenCalled();
  });
});
