import { afterEach, describe, it, vi } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { SessionEndedEvent } from '../../domain/events/session-ended.event';
import { closeCampaigns, openCampaigns } from '../../testing/campaigns-fixture';
import { EndSessionCommand, type SessionEndEntry } from './end-session.command';

afterEach(closeCampaigns);
afterEach(() => {
  vi.restoreAllMocks();
});

const system = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

/** What a caller logs with the end, as play's end without a wrap-up does. */
const ENTRY: SessionEndEntry = {
  kind: 'session_ended_by_spec',
  payload: { why: 'spec' },
  visibility: 'owner_audit'
};

async function openSession() {
  const fixture = await openCampaigns();
  const campaignId = fixture.campaigns.create({ name: 'Ashfall', playMode: 'solo', ...system });
  const sessionId = fixture.sessions.create({ campaignId, title: 'Session 1' });
  const session: SessionContext = { campaignId, system, sessionId };

  return { ...fixture, campaignId, sessionId, session };
}

describe('EndSessionHandler', () => {
  it('closes an open session and publishes its end', async () => {
    const { commandBus, sessions, published, campaignId, sessionId, session } = await openSession();

    await expect(commandBus.execute(new EndSessionCommand(session))).resolves.toBe(true);

    expect(sessions.get(sessionId)).toMatchObject({
      status: 'closed',
      closedAt: expect.any(String)
    });
    expect(published).toEqual([new SessionEndedEvent(sessionId, campaignId)]);
  });

  it("logs the caller's entry with the close, with no turn", async () => {
    const { commandBus, eventLog, sessions, sessionId, session } = await openSession();

    await expect(commandBus.execute(new EndSessionCommand(session, ENTRY))).resolves.toBe(true);

    expect(sessions.get(sessionId)?.status).toBe('closed');
    expect(eventLog.listRecent(sessionId)).toEqual([
      expect.objectContaining({
        kind: 'session_ended_by_spec',
        payload: { why: 'spec' },
        visibility: 'owner_audit',
        turnId: null
      })
    ]);
  });

  it('logs no entry for a session that closed since the caller read it, and answers false', async () => {
    const { commandBus, eventLog, sessions, published, sessionId, session } = await openSession();
    sessions.close(sessionId);

    await expect(commandBus.execute(new EndSessionCommand(session, ENTRY))).resolves.toBe(false);

    expect(eventLog.listRecent(sessionId)).toEqual([]);
    expect(published).toEqual([]);
  });

  it('leaves the session open when its entry cannot be written, and the retry logs one entry', async () => {
    const { commandBus, eventLog, sessions, published, sessionId, session } = await openSession();
    vi.spyOn(eventLog, 'append').mockImplementationOnce(() => {
      throw new Error('disk full');
    });

    await expect(commandBus.execute(new EndSessionCommand(session, ENTRY))).rejects.toThrow(
      'disk full'
    );

    expect(sessions.get(sessionId)?.status).toBe('open');
    expect(published).toEqual([]);

    // The next append writes.
    await expect(commandBus.execute(new EndSessionCommand(session, ENTRY))).resolves.toBe(true);
    expect(eventLog.listRecent(sessionId).map(({ kind }) => kind)).toEqual([
      'session_ended_by_spec'
    ]);
  });

  it('does nothing for a session that ended already: no write, no event, no error', async () => {
    const { commandBus, db, sessions, published, sessionId, session } = await openSession();
    await commandBus.execute(new EndSessionCommand(session));
    db.prepare(`UPDATE sessions SET closed_at = '2026-04-19 10:00:00' WHERE id = ?`).run(sessionId);
    published.length = 0;

    await expect(commandBus.execute(new EndSessionCommand(session))).resolves.toBe(false);

    expect(defined(sessions.get(sessionId), 'session').closedAt).toBe('2026-04-19 10:00:00');
    expect(published).toEqual([]);
  });

  it('does nothing for a session that does not exist', async () => {
    const { commandBus, published, session } = await openSession();

    await expect(
      commandBus.execute(new EndSessionCommand({ ...session, sessionId: 'missing' }))
    ).resolves.toBe(false);
    expect(published).toEqual([]);
  });
});
