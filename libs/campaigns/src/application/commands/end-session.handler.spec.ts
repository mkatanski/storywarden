import { afterEach, describe, it } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { SessionEndedEvent } from '../../domain/events/session-ended.event';
import { closeCampaigns, openCampaigns } from '../../testing/campaigns-fixture';
import { EndSessionCommand } from './end-session.command';

afterEach(closeCampaigns);

const system = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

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

    await commandBus.execute(new EndSessionCommand(session));

    expect(sessions.get(sessionId)).toMatchObject({
      status: 'closed',
      closedAt: expect.any(String)
    });
    expect(published).toEqual([new SessionEndedEvent(sessionId, campaignId)]);
  });

  it('does nothing for a session that ended already: no write, no event, no error', async () => {
    const { commandBus, db, sessions, published, sessionId, session } = await openSession();
    await commandBus.execute(new EndSessionCommand(session));
    db.prepare(`UPDATE sessions SET closed_at = '2026-04-19 10:00:00' WHERE id = ?`).run(sessionId);
    published.length = 0;

    await expect(commandBus.execute(new EndSessionCommand(session))).resolves.toBeUndefined();

    expect(defined(sessions.get(sessionId), 'session').closedAt).toBe('2026-04-19 10:00:00');
    expect(published).toEqual([]);
  });

  it('does nothing for a session that does not exist', async () => {
    const { commandBus, published, session } = await openSession();

    await expect(
      commandBus.execute(new EndSessionCommand({ ...session, sessionId: 'missing' }))
    ).resolves.toBeUndefined();
    expect(published).toEqual([]);
  });
});
