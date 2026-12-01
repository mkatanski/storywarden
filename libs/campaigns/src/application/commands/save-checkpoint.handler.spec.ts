import { afterEach, describe, it, vi } from 'vitest';
import { expect, defined } from '@storywarden/shared/testing';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import { DrizzleTurnRepository } from '@storywarden/audit/testing';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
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
  /** The session, whose turn comes from `readTurn` at each access and counts its reads. */
  const sessionReadingTurn = (readTurn: () => TurnMetadata | undefined) => {
    const reads = { count: 0 };
    const context: SessionContext = {
      ...session(SESSION_ID),
      get turn() {
        reads.count += 1;
        return readTurn();
      }
    };

    return { session: context, reads };
  };

  return { ...fixture, campaignId, session, sessionReadingTurn };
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
    eventLog.append(
      SESSION_ID,
      'player_input',
      { text: 'We wait.' },
      { visibility: 'public', turn: undefined }
    );
    eventLog.append(
      SESSION_ID,
      'gm_response',
      { text: 'Dawn breaks.' },
      { visibility: 'public', turn: undefined }
    );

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

  it('snapshots the last exchange however many tool events came after it', async () => {
    const { commandBus, checkpoints, eventLog, campaignId, session } =
      await openCheckpointFixture();
    const outsideATurn = { visibility: 'public', turn: undefined } as const;
    eventLog.append(SESSION_ID, 'player_input', { text: 'We wait.' }, outsideATurn);
    eventLog.append(SESSION_ID, 'gm_response', { text: 'Dawn breaks.' }, outsideATurn);
    for (let roll = 1; roll <= 9; roll += 1) {
      eventLog.append(SESSION_ID, 'dice_rolled', { total: roll }, outsideATurn);
    }
    eventLog.append(
      SESSION_ID,
      'gm_roll',
      { total: 4 },
      { visibility: 'gm_hidden', turn: undefined }
    );

    const checkpointId = await commandBus.execute(
      new SaveCheckpointCommand(session(SESSION_ID), 'dawn')
    );

    expect(checkpoints.load(campaignId, checkpointId)).toMatchObject({
      recentDialogue: ['Player: We wait.', 'GM: Dawn breaks.']
    });
  });

  it("snapshots the session's last 8 dialogue events, oldest first", async () => {
    const { commandBus, checkpoints, eventLog, campaignId, session } =
      await openCheckpointFixture();
    const outsideATurn = { visibility: 'public', turn: undefined } as const;
    for (let exchange = 1; exchange <= 5; exchange += 1) {
      eventLog.append(SESSION_ID, 'player_input', { text: `Step ${exchange}.` }, outsideATurn);
      eventLog.append(SESSION_ID, 'dice_rolled', { total: exchange }, outsideATurn);
      eventLog.append(SESSION_ID, 'gm_response', { text: `Answer ${exchange}.` }, outsideATurn);
    }

    const checkpointId = await commandBus.execute(
      new SaveCheckpointCommand(session(SESSION_ID), 'later')
    );

    expect(checkpoints.load(campaignId, checkpointId)).toMatchObject({
      recentDialogue: [
        'Player: Step 2.',
        'GM: Answer 2.',
        'Player: Step 3.',
        'GM: Answer 3.',
        'Player: Step 4.',
        'GM: Answer 4.',
        'Player: Step 5.',
        'GM: Answer 5.'
      ]
    });
  });

  it('logs checkpoint_saved in the turn in progress', async () => {
    const { commandBus, db, eventLog, sessionReadingTurn } = await openCheckpointFixture();
    const started = new DrizzleTurnRepository(drizzleDatabaseOn(db)).start({
      sessionId: SESSION_ID,
      policyVersionId: 1
    });
    const { session } = sessionReadingTurn(() => ({ turnId: started.id, policyVersionId: 1 }));

    const checkpointId = await commandBus.execute(new SaveCheckpointCommand(session, 'camp'));

    expect(eventLog.listRecent(SESSION_ID)).toEqual([
      expect.objectContaining({
        kind: 'checkpoint_saved',
        payload: { checkpointId, label: 'camp' },
        turnId: started.id,
        policyVersionId: 1
      })
    ]);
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

  it('rolls the checkpoint back when the turn cannot be read', async () => {
    const { commandBus, db, eventLog, published, sessionReadingTurn } =
      await openCheckpointFixture();
    const { session, reads } = sessionReadingTurn(() => {
      throw new SyntaxError('Unexpected token');
    });

    await expect(commandBus.execute(new SaveCheckpointCommand(session, 'camp'))).rejects.toThrow(
      SyntaxError
    );
    expect(reads.count).toBe(1);
    expect(db.prepare('SELECT id FROM checkpoints').all()).toEqual([]);
    expect(eventLog.listRecent(SESSION_ID)).toEqual([]);
    expect(published).toEqual([]);
  });
});
