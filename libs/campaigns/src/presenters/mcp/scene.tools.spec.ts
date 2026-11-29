import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import type { SceneState } from '../../domain/scene.types';
import { createToolRegistry } from '@storywarden/core/mcp';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import { SaveCheckpointCommand } from '../../application/commands/save-checkpoint.command';
import { SaveCheckpointHandler } from '../../application/commands/save-checkpoint.handler';
import { UpdateSceneCommand } from '../../application/commands/update-scene.command';
import { UpdateSceneHandler } from '../../application/commands/update-scene.handler';
import { DEFAULT_SCENE_STATE } from '../../domain/value-objects/scene';
import { closeCampaigns, openCampaigns } from '../../testing/campaigns-fixture';
import { SceneTools } from './scene.tools';

afterEach(closeCampaigns);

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
 * The scene tools on the campaigns context's buses, over real repositories on a database that
 * holds the session's campaign and session row, with an event log that keeps its appends.
 */
async function setup() {
  const eventLog = createFakeEventLog();
  const fixture = await openCampaigns({ eventLog });
  seedCampaign(fixture.db, { id: session.campaignId });
  seedSession(fixture.db, { campaignId: session.campaignId, id: session.sessionId });

  return {
    ...fixture,
    eventLog,
    registry: createToolRegistry([fixture.moduleRef.get(SceneTools)], {
      turnContextAvailable: true
    }).forSession(session)
  };
}

describe('scene tools', () => {
  it('registers its tools in declaration order', async () => {
    expect((await setup()).registry.tools.map((tool) => tool.name)).toEqual([
      'get_scene_state',
      'update_scene_state',
      'save_checkpoint',
      'load_checkpoint'
    ]);
  });

  it('loads the persisted scene or the default one', async () => {
    const persisted = await setup();
    persisted.sessions.setSceneState(session.sessionId, ruins);

    await expect(persisted.registry.execute('get_scene_state', {})).resolves.toEqual(ruins);
    await expect((await setup()).registry.execute('get_scene_state', {})).resolves.toEqual(
      DEFAULT_SCENE_STATE
    );
  });

  it('returns the saved scene from update_scene_state', async () => {
    const { sessions, eventLog, registry } = await setup();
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

  it('dispatches the scene update to the session', async () => {
    const { moduleRef, registry } = await setup();
    const update = vi.spyOn(moduleRef.get(UpdateSceneHandler), 'execute');

    await registry.execute('update_scene_state', { title: 'Ruins', round: 2 });

    expect(update).toHaveBeenCalledWith(
      new UpdateSceneCommand(session, { title: 'Ruins', round: 2 })
    );
  });

  it('saves a checkpoint of the session', async () => {
    const { moduleRef, registry } = await setup();
    const save = vi
      .spyOn(moduleRef.get(SaveCheckpointHandler), 'execute')
      .mockResolvedValue('cp_1');

    await expect(registry.execute('save_checkpoint', { label: ' before boss ' })).resolves.toEqual({
      checkpointId: 'cp_1'
    });
    expect(save).toHaveBeenCalledWith(new SaveCheckpointCommand(session, 'before boss'));
  });

  it('rejects a whitespace-only checkpoint label', async () => {
    const { moduleRef, registry } = await setup();
    const save = vi
      .spyOn(moduleRef.get(SaveCheckpointHandler), 'execute')
      .mockResolvedValue('cp_1');

    await expect(registry.execute('save_checkpoint', { label: '   ' })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool save_checkpoint: /
    );
    expect(save).not.toHaveBeenCalled();
  });

  it('round-trips checkpoints through the database', async () => {
    const { checkpoints, registry } = await setup();
    const snapshot = {
      party: [],
      recap: 'They rested.',
      recentDialogue: ['GM> Dawn.'],
      scene: ruins
    };
    const checkpointId = checkpoints.save({
      campaignId: session.campaignId,
      sessionId: session.sessionId,
      label: 'before-battle',
      snapshot
    });

    await expect(registry.execute('load_checkpoint', { checkpointId })).resolves.toEqual({
      checkpoint: snapshot
    });
    await expect(registry.execute('load_checkpoint', { checkpointId: 'missing' })).resolves.toEqual(
      { checkpoint: null }
    );
  });

  it('finds no checkpoint of another campaign, as for an id without one', async () => {
    const { db, checkpoints, registry } = await setup();
    const otherCampaignId = seedCampaign(db, { name: 'Emberfall' });
    const checkpointId = checkpoints.save({
      campaignId: otherCampaignId,
      sessionId: seedSession(db, { campaignId: otherCampaignId }),
      label: 'their camp',
      snapshot: { party: [], recap: 'Theirs.', recentDialogue: [], scene: ruins }
    });

    await expect(registry.execute('load_checkpoint', { checkpointId })).resolves.toEqual({
      checkpoint: null
    });
  });

  it('rejects a stored checkpoint that does not match the snapshot schema', async () => {
    const { checkpoints, registry } = await setup();
    vi.spyOn(checkpoints, 'load').mockReturnValue({ recap: 'Only a recap.' });

    await expect(registry.execute('load_checkpoint', { checkpointId: 'cp_1' })).rejects.toThrow(
      'Invalid checkpoint snapshot: cp_1'
    );
  });

  it('ignores an id alias for load_checkpoint', async () => {
    const { checkpoints, registry } = await setup();
    const load = vi.spyOn(checkpoints, 'load').mockReturnValue(null);

    await expect(registry.execute('load_checkpoint', { id: 'cp_1' })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool load_checkpoint: /
    );
    expect(load).not.toHaveBeenCalled();
  });
});
