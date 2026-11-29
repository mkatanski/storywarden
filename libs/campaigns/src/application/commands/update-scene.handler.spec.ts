import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import { DrizzleTurnRepository } from '@storywarden/audit/testing';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import { SceneUpdatedEvent } from '../../domain/events/scene-updated.event';
import { DEFAULT_SCENE_STATE } from '../../domain/value-objects/scene';
import { closeCampaigns, openCampaigns } from '../../testing/campaigns-fixture';
import { UpdateSceneCommand } from './update-scene.command';

afterEach(closeCampaigns);

const system = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

async function openSession() {
  const fixture = await openCampaigns();
  const campaignId = fixture.campaigns.create({ name: 'Ashfall', playMode: 'solo', ...system });
  const sessionId = fixture.sessions.create({ campaignId, title: 'Session 1' });

  return { ...fixture, campaignId, sessionId };
}

/** A session whose turn is read at each access, and counts how often it was read. */
function sessionInTurn(
  campaignId: string,
  sessionId: string,
  readTurn: () => TurnMetadata | undefined
) {
  const reads = { count: 0 };
  const session: SessionContext = {
    campaignId,
    system,
    sessionId,
    get turn() {
      reads.count += 1;
      return readTurn();
    }
  };

  return { session, reads };
}

describe('UpdateSceneHandler', () => {
  it('saves the scene, logs scene_updated in the turn in progress, and publishes the update', async () => {
    const { commandBus, db, sessions, eventLog, published, campaignId, sessionId } =
      await openSession();
    const started = new DrizzleTurnRepository(drizzleDatabaseOn(db)).start({
      sessionId,
      policyVersionId: 1
    });
    const turn = { turnId: started.id, policyVersionId: 1 };
    const { session } = sessionInTurn(campaignId, sessionId, () => turn);

    const scene = await commandBus.execute(
      new UpdateSceneCommand(session, { locationId: 'gate', round: 1 })
    );

    expect(scene).toEqual({ ...DEFAULT_SCENE_STATE, locationId: 'gate', round: 1 });
    expect(sessions.getSceneState(sessionId)).toEqual(scene);
    expect(eventLog.listRecent(sessionId)).toEqual([
      expect.objectContaining({
        kind: 'scene_updated',
        payload: scene,
        visibility: 'public',
        turnId: started.id,
        policyVersionId: 1
      })
    ]);
    expect(published).toEqual([new SceneUpdatedEvent(sessionId, scene)]);
  });

  it('logs scene_updated without a turn outside a turn', async () => {
    const { commandBus, eventLog, campaignId, sessionId } = await openSession();
    const { session } = sessionInTurn(campaignId, sessionId, () => undefined);

    await commandBus.execute(new UpdateSceneCommand(session, { title: 'Gate' }));

    expect(eventLog.listRecent(sessionId)).toEqual([
      expect.objectContaining({ kind: 'scene_updated', turnId: null, policyVersionId: null })
    ]);
  });

  it('refuses a scene without a title before it reads the turn, and saves nothing', async () => {
    const { commandBus, sessions, eventLog, published, campaignId, sessionId } =
      await openSession();
    sessions.setSceneState(sessionId, { ...DEFAULT_SCENE_STATE, title: ' ' });
    const { session, reads } = sessionInTurn(campaignId, sessionId, () => undefined);

    await expect(
      commandBus.execute(new UpdateSceneCommand(session, { summary: 'Quiet.' }))
    ).rejects.toThrow('Scene updates must include non-empty location and title');
    expect(reads.count).toBe(0);
    expect(sessions.getSceneState(sessionId)).toMatchObject({ title: ' ' });
    expect(eventLog.listRecent(sessionId)).toEqual([]);
    expect(published).toEqual([]);
  });

  it('fails with nothing saved when the turn cannot be read', async () => {
    const { commandBus, sessions, eventLog, published, campaignId, sessionId } =
      await openSession();
    const { session } = sessionInTurn(campaignId, sessionId, () => {
      throw new SyntaxError('Unexpected token');
    });

    await expect(
      commandBus.execute(new UpdateSceneCommand(session, { title: 'Gate' }))
    ).rejects.toThrow(SyntaxError);
    expect(sessions.getSceneState(sessionId)).toBeNull();
    expect(eventLog.listRecent(sessionId)).toEqual([]);
    expect(published).toEqual([]);
  });

  it('rolls the scene back, and publishes nothing, when scene_updated cannot be logged', async () => {
    const { commandBus, sessions, eventLog, published, campaignId, sessionId } =
      await openSession();
    const { session } = sessionInTurn(campaignId, sessionId, () => undefined);
    vi.spyOn(eventLog, 'append').mockImplementation(() => {
      throw new Error('event log unavailable');
    });

    await expect(
      commandBus.execute(new UpdateSceneCommand(session, { title: 'Gate' }))
    ).rejects.toThrow('event log unavailable');
    expect(sessions.getSceneState(sessionId)).toBeNull();
    expect(published).toEqual([]);
  });

  it('refuses a session that does not exist', async () => {
    const { commandBus, campaignId } = await openSession();
    const { session } = sessionInTurn(campaignId, 'missing', () => undefined);

    await expect(
      commandBus.execute(new UpdateSceneCommand(session, { title: 'Gate' }))
    ).rejects.toThrow('Missing session: missing');
  });
});
