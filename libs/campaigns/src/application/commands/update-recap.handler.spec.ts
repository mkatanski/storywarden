import { afterEach, describe, it } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { RecapUpdatedEvent } from '../../domain/events/recap-updated.event';
import { closeCampaigns, openCampaigns } from '../../testing/campaigns-fixture';
import { UpdateRecapCommand } from './update-recap.command';

afterEach(closeCampaigns);

const system = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

async function openSession() {
  const fixture = await openCampaigns();
  const campaignId = fixture.campaigns.create({ name: 'Ashfall', playMode: 'solo', ...system });
  const sessionId = fixture.sessions.create({ campaignId, title: 'Session 1' });
  const session: SessionContext = { campaignId, system, sessionId };

  return { ...fixture, sessionId, session };
}

describe('UpdateRecapHandler', () => {
  it('adds the exchange to the recap as it is stored, and publishes the new recap', async () => {
    const { commandBus, sessions, published, sessionId, session } = await openSession();
    sessions.updateRecap(sessionId, 'GM: Welcome.');

    await commandBus.execute(
      new UpdateRecapCommand(session, { playerInput: 'I knock.', gmResponse: 'The door opens.' })
    );

    const recap = 'GM: Welcome.\nPlayer: I knock.\nGM: The door opens.';

    expect(defined(sessions.get(sessionId), 'session').recap).toBe(recap);
    expect(published).toEqual([new RecapUpdatedEvent(sessionId, recap)]);
  });

  it('refuses a session that does not exist, and publishes nothing', async () => {
    const { commandBus, published, session } = await openSession();

    await expect(
      commandBus.execute(
        new UpdateRecapCommand(
          { ...session, sessionId: 'missing' },
          { playerInput: 'Hello.', gmResponse: 'Hi.' }
        )
      )
    ).rejects.toThrow('Missing session: missing');
    expect(published).toEqual([]);
  });
});
