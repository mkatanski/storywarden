import { afterEach, describe, it, vi } from 'vitest';
import { EventLogRepository } from '@storywarden/audit';
import { SessionRepository } from '@storywarden/campaigns';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext,
  type LiveSessionContext
} from '../../testing/live-session-context';
import { sessionEvents } from '../../testing/session-records';
import { EndSessionWithoutWrapUpCommand } from './end-session-without-wrap-up.command';
import { NarrateOpeningCommand } from './narrate-opening.command';

afterEach(closeLiveSessionContexts);
afterEach(() => {
  vi.restoreAllMocks();
});

/** Fails the session's opening, as a GM that cannot narrate it does; the session stays open. */
async function failOpening({ commandBus, session, scripted }: LiveSessionContext) {
  scripted.queueRuns(() => {
    throw new Error('The GM is silent.');
  });
  await expect(
    commandBus.execute(new NarrateOpeningCommand(session, 'new_session'))
  ).rejects.toThrow('The GM is silent.');
}

function countTurns({ storage }: LiveSessionContext) {
  return storage.db.prepare('SELECT COUNT(*) AS count FROM turns').get();
}

describe('EndSessionWithoutWrapUpHandler', () => {
  it('ends the open session whose opening failed, with an owner entry in no turn, and narrates nothing', async () => {
    const context = await openLiveSessionContext();
    const { commandBus, storage, session, scripted } = context;
    await failOpening(context);
    const narrated = scripted.inputs.length;

    await expect(
      commandBus.execute(new EndSessionWithoutWrapUpCommand(session.campaignId))
    ).resolves.toEqual({ ok: true, value: { id: session.sessionId, title: 'Current Session' } });

    expect(storage.campaign.sessions.get(session.sessionId)?.status).toBe('closed');
    expect(sessionEvents(storage, session.sessionId).map(({ kind }) => kind)).toEqual([
      'session_opening_started',
      'session_opening_failed',
      'session_ended_without_wrap_up'
    ]);
    expect(storage.eventLog.listOwnerAudit(session.sessionId)).toEqual([
      expect.objectContaining({
        kind: 'session_ended_without_wrap_up',
        payload: {},
        turnId: null,
        visibility: 'owner_audit'
      })
    ]);
    expect(countTurns(context)).toEqual({ count: 0 });
    expect(scripted.inputs).toHaveLength(narrated);
  });

  it('refuses a campaign without an open session, and one that does not exist, and writes nothing', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();
    const end = (campaignId: string) =>
      commandBus.execute(new EndSessionWithoutWrapUpCommand(campaignId));
    await end(session.campaignId);
    const logged = sessionEvents(storage, session.sessionId);

    await expect(end(session.campaignId)).resolves.toEqual({
      ok: false,
      error: { kind: 'no_open_session', campaignId: session.campaignId }
    });
    await expect(end('missing-campaign')).resolves.toEqual({
      ok: false,
      error: { kind: 'campaign_not_found', campaignId: 'missing-campaign' }
    });
    expect(sessionEvents(storage, session.sessionId)).toEqual(logged);
  });

  it("never ends another campaign's open session", async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();
    const otherId = storage.campaign.campaigns.create({
      name: 'Emberfall',
      playMode: 'solo',
      systemModuleId: session.system.systemModuleId,
      systemModuleVersion: session.system.systemModuleVersion
    });

    await expect(commandBus.execute(new EndSessionWithoutWrapUpCommand(otherId))).resolves.toEqual({
      ok: false,
      error: { kind: 'no_open_session', campaignId: otherId }
    });
    expect(storage.campaign.sessions.get(session.sessionId)?.status).toBe('open');
    expect(sessionEvents(storage, session.sessionId)).toEqual([]);
  });

  it('leaves the session open and logs nothing when the end fails, so a retry logs one end', async () => {
    const context = await openLiveSessionContext();
    const { app, commandBus, storage, session } = context;
    await failOpening(context);
    const logged = sessionEvents(storage, session.sessionId);
    vi.spyOn(app.get(EventLogRepository), 'append').mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    const end = () => commandBus.execute(new EndSessionWithoutWrapUpCommand(session.campaignId));

    await expect(end()).rejects.toThrow('disk full');

    expect(storage.campaign.sessions.get(session.sessionId)?.status).toBe('open');
    expect(sessionEvents(storage, session.sessionId)).toEqual(logged);

    await expect(end()).resolves.toMatchObject({ ok: true });
    expect(storage.eventLog.listOwnerAudit(session.sessionId).map(({ kind }) => kind)).toEqual([
      'session_ended_without_wrap_up'
    ]);
  });

  it('answers no open session, and logs nothing, for a session another writer closed after it was read', async () => {
    const { app, commandBus, storage, session } = await openLiveSessionContext();
    const sessions = app.get(SessionRepository);
    const getLatestOpen = sessions.getLatestOpenByCampaign.bind(sessions);
    vi.spyOn(sessions, 'getLatestOpenByCampaign').mockImplementation((campaignId) => {
      const open = getLatestOpen(campaignId);

      // Another process ends the session once it was read, here through the spec's own connection.
      storage.campaign.sessions.close(session.sessionId);

      return open;
    });

    await expect(
      commandBus.execute(new EndSessionWithoutWrapUpCommand(session.campaignId))
    ).resolves.toEqual({
      ok: false,
      error: { kind: 'no_open_session', campaignId: session.campaignId }
    });
    expect(storage.eventLog.listOwnerAudit(session.sessionId)).toEqual([]);
  });
});
