import { describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { CharacterScope } from '@storywarden/characters';
import { SqliteCharacterRepository } from '@storywarden/characters/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import type { SceneState } from '../../domain/scene.types';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { CheckpointService } from '../../application/checkpoint.service';
import { DrizzleCheckpointRepository } from '../../infrastructure/persistence/drizzle-checkpoint.repository';
import { DrizzleSessionRepository } from '../../infrastructure/persistence/drizzle-session.repository';
import { createToolRegistry } from '@storywarden/core/mcp';
import { SceneTools } from './scene.tools';
import { DEFAULT_SCENE_STATE } from '../../application/session-records';
import {
  gameDatabaseOn,
  seedCampaign,
  seedSession,
  drizzleDatabaseOn
} from '@storywarden/core/testing';

const ruins: SceneState = {
  locationId: 'ruins',
  title: 'Ruins',
  summary: 'Broken pillars.',
  activeNpcIds: [],
  openThreads: [],
  round: 0
};

const session: SessionContext = {
  campaignId: 'campaign-1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
  sessionId: 'session-1'
};

/**
 * The scene tools over real repositories on an in-memory database that holds the session's
 * campaign and session row, with an event log that keeps its appends.
 */
function setup() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const database = gameDatabaseOn(db);
  const drizzle = drizzleDatabaseOn(db);
  seedCampaign(db, { id: session.campaignId });
  seedSession(db, { campaignId: session.campaignId, id: session.sessionId });
  const sessions = new DrizzleSessionRepository(drizzle);
  const checkpoints = new DrizzleCheckpointRepository(drizzle);
  const eventLog = createFakeEventLog();
  const checkpointService = new CheckpointService(
    sessions,
    checkpoints,
    eventLog,
    new CharacterScope(new SqliteCharacterRepository(database))
  );
  const tools = new SceneTools(sessions, checkpointService, checkpoints, eventLog);

  return {
    sessions,
    checkpoints,
    checkpointService,
    eventLog,
    registry: createToolRegistry([tools], { turnContextAvailable: true }).forSession(session)
  };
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
    const persisted = setup();
    persisted.sessions.setSceneState(session.sessionId, ruins);

    await expect(persisted.registry.execute('get_scene_state', {})).resolves.toEqual(ruins);
    await expect(setup().registry.execute('get_scene_state', {})).resolves.toEqual(
      DEFAULT_SCENE_STATE
    );
  });

  it('returns the saved scene from update_scene_state', async () => {
    const { sessions, eventLog, registry } = setup();
    sessions.setSceneState(session.sessionId, ruins);
    const setSceneState = vi.spyOn(sessions, 'setSceneState');
    const expected = { ...ruins, title: 'Flooded Ruins', round: 1 };

    await expect(
      registry.execute('update_scene_state', { title: ' Flooded Ruins ', round: 1 })
    ).resolves.toEqual({ ok: true, scene: expected });
    expect(setSceneState).toHaveBeenCalledWith('session-1', expected);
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
    const { checkpointService, registry } = setup();
    const save = vi.spyOn(checkpointService, 'save').mockReturnValue('cp_1');

    await expect(registry.execute('save_checkpoint', { label: ' before boss ' })).resolves.toEqual({
      checkpointId: 'cp_1'
    });
    expect(save).toHaveBeenCalledWith(session, 'before boss');
  });

  it('rejects a whitespace-only checkpoint label', async () => {
    const { checkpointService, registry } = setup();
    const save = vi.spyOn(checkpointService, 'save').mockReturnValue('cp_1');

    await expect(registry.execute('save_checkpoint', { label: '   ' })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool save_checkpoint: /
    );
    expect(save).not.toHaveBeenCalled();
  });

  it('round-trips checkpoints through the database', async () => {
    const { checkpoints, registry } = setup();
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
    const { checkpoints, registry } = setup();
    vi.spyOn(checkpoints, 'load').mockReturnValue({ recap: 'Only a recap.' });

    await expect(registry.execute('load_checkpoint', { checkpointId: 'cp_1' })).rejects.toThrow(
      'Invalid checkpoint snapshot: cp_1'
    );
  });

  it('ignores an id alias for load_checkpoint', async () => {
    const { checkpoints, registry } = setup();
    const load = vi.spyOn(checkpoints, 'load').mockReturnValue(null);

    await expect(registry.execute('load_checkpoint', { id: 'cp_1' })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool load_checkpoint: /
    );
    expect(load).not.toHaveBeenCalled();
  });
});
