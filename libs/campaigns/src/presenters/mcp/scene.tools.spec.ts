import { describe, it, vi } from 'vitest';
import { expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import type { SceneState } from '../../domain/scene.types';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { SqliteCheckpointRepository } from '../../infrastructure/persistence/sqlite-checkpoint.repository';
import { createToolRegistry } from '@storywarden/core/mcp';
import { SceneTools, type SceneToolsDeps } from './scene.tools';
import { DEFAULT_SCENE_STATE } from '../../application/session-records';
import { gameDatabaseOn } from '@storywarden/core/testing';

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

const session: SessionContext = {
  campaignId: 'campaign-1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
  sessionId: 'session-1'
};

function setup(overrides: Partial<SceneToolsDeps> = {}) {
  const eventLog = createFakeEventLog();
  const tools = new SceneTools({
    session: () => session,
    sessions: {
      getSceneState: notStubbed('sessions.getSceneState'),
      setSceneState: notStubbed('sessions.setSceneState')
    },
    eventLog,
    checkpointService: { save: notStubbed('checkpointService.save') },
    checkpoints: { load: notStubbed('checkpoints.load') },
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

  it('saves a checkpoint of the session', async () => {
    const save = vi.fn(() => 'cp_1');
    const { registry } = setup({ checkpointService: { save } });

    await expect(registry.execute('save_checkpoint', { label: ' before boss ' })).resolves.toEqual({
      checkpointId: 'cp_1'
    });
    expect(save).toHaveBeenCalledWith(session, 'before boss');
  });

  it('rejects a whitespace-only checkpoint label', async () => {
    const save = vi.fn(() => 'cp_1');
    const { registry } = setup({ checkpointService: { save } });

    await expect(registry.execute('save_checkpoint', { label: '   ' })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool save_checkpoint: /
    );
    expect(save).not.toHaveBeenCalled();
  });

  it('round-trips checkpoints through the database', async () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const checkpoints = new SqliteCheckpointRepository(gameDatabaseOn(db));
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
