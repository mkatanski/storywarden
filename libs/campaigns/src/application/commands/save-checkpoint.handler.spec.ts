import { afterEach, describe, it, vi } from 'vitest';
import { expect, defined } from '@storywarden/shared/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { CheckpointSavedEvent } from '../../domain/events/checkpoint-saved.event';
import { closeCampaigns, openCampaigns } from '../../testing/campaigns-fixture';
import { SaveCheckpointCommand } from './save-checkpoint.command';
import { SaveCheckpointHandler } from './save-checkpoint.handler';

const SESSION_ID = 'session-1';

afterEach(closeCampaigns);

/** The campaigns context with one campaign and its session. */
async function openCheckpointFixture() {
  const fixture = await openCampaigns();
  const system = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };
  const campaignId = fixture.campaigns.create({
    name: 'Session runtime',
    playMode: 'solo',
    ...system
  });
  fixture.sessions.ensure({ id: SESSION_ID, campaignId, title: 'Session' });
  const session = (sessionId: string): SessionContext => ({ campaignId, system, sessionId });

  return { ...fixture, campaignId, session };
}

describe('SaveCheckpointHandler', () => {
  it('saves a checkpoint in the session and its campaign', async () => {
    const { moduleRef, db, eventLog, campaignId, session } = await openCheckpointFixture();

    const checkpointId = await moduleRef
      .get(SaveCheckpointHandler)
      .execute(new SaveCheckpointCommand(session(SESSION_ID), 'camp'));
    const latest = defined(eventLog.listRecent(SESSION_ID, 1).at(0), 'latest event');

    expect(checkpointId).toEqual(expect.any(String));
    expect(latest.kind).toBe('checkpoint_saved');
    expect(latest.payload).toEqual({ checkpointId, label: 'camp' });
    expect(
      db.prepare('SELECT campaign_id AS campaignId, session_id AS sessionId FROM checkpoints').all()
    ).toEqual([{ campaignId, sessionId: SESSION_ID }]);
  });

  it('snapshots the party, the recap, the recent dialogue and the scene, and publishes the save', async () => {
    const { commandBus, checkpoints, eventLog, sessions, published, campaignId, session } =
      await openCheckpointFixture();
    sessions.updateRecap(SESSION_ID, 'They rested.');
    eventLog.append(SESSION_ID, 'player_input', { text: 'We wait.' });
    eventLog.append(SESSION_ID, 'gm_response', { text: 'Dawn breaks.' });

    const checkpointId = await commandBus.execute(
      new SaveCheckpointCommand(session(SESSION_ID), 'dawn')
    );

    expect(checkpoints.load(campaignId, checkpointId)).toEqual({
      party: [],
      recap: 'They rested.',
      recentDialogue: ['Player: We wait.', 'GM: Dawn breaks.'],
      scene: expect.objectContaining({ locationId: 'camp', title: 'At Camp' })
    });
    expect(published).toEqual([new CheckpointSavedEvent(SESSION_ID, checkpointId, 'dawn')]);
  });

  it('rolls the checkpoint back, and publishes nothing, when checkpoint_saved cannot be logged', async () => {
    const { commandBus, db, eventLog, published, session } = await openCheckpointFixture();
    vi.spyOn(eventLog, 'append').mockImplementation(() => {
      throw new Error('event log unavailable');
    });

    await expect(
      commandBus.execute(new SaveCheckpointCommand(session(SESSION_ID), 'camp'))
    ).rejects.toThrow('event log unavailable');
    expect(db.prepare('SELECT id FROM checkpoints').all()).toEqual([]);
    expect(published).toEqual([]);
  });

  it('refuses a checkpoint when the session row is missing', async () => {
    const { commandBus, published, session } = await openCheckpointFixture();

    await expect(
      commandBus.execute(new SaveCheckpointCommand(session('missing-session'), 'camp'))
    ).rejects.toThrow('Missing session: missing-session');
    expect(published).toEqual([]);
  });
});
