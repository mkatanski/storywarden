import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { EndSessionCommand } from '@storywarden/campaigns';
import { expect } from '@storywarden/shared/testing';
import {
  closeHostConnections,
  openHostConnection,
  type HostConnectionContext
} from '../../testing/host-connection';

afterEach(closeHostConnections);

const createdCampaign = z.object({ campaign: z.object({ id: z.string() }) });
const openedSession = z.object({ session: z.object({ id: z.string() }) });

const PIN = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

/** A connection that chose a new `example-fantasy` campaign, named `Ashfall`. */
async function openWithCampaign(): Promise<HostConnectionContext & { campaignId: string }> {
  const context = await openHostConnection();
  const { campaign } = createdCampaign.parse(
    await context.tools.execute('create_campaign', {
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      name: 'Ashfall',
      playMode: 'solo'
    })
  );

  return { ...context, campaignId: campaign.id };
}

function countRows({ storage }: HostConnectionContext, table: 'sessions' | 'turns') {
  return storage.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get();
}

describe('HostSessionTools', () => {
  it('needs a chosen campaign to open a session, and names the tools that choose one', async () => {
    const { tools } = await openHostConnection();

    await expect(tools.execute('open_session', {})).rejects.toThrow(
      'No campaign is chosen: call create_campaign or choose_campaign first (see list_campaigns).'
    );
  });

  it('opens no session before the campaign has a playable character, and names the tools that add one', async () => {
    const context = await openWithCampaign();

    await expect(context.tools.execute('open_session', {})).rejects.toThrow(
      'Campaign Ashfall has no playable character yet: add one with import_character (see ' +
        'list_character_templates) or start_character_draft, then call open_session again.'
    );
    expect(countRows(context, 'sessions')).toEqual({ count: 0 });
  });

  it("opens the campaign's next session, and shows it in the connection's status", async () => {
    const context = await openWithCampaign();
    await context.tools.execute('import_character', { templateId: 'apprentice-scout' });

    const opened = await context.tools.execute('open_session', {});
    const { session } = z.object({ session: z.object({ id: z.string() }) }).parse(opened);

    expect(opened).toEqual({
      campaign: expect.objectContaining({ id: context.campaignId, name: 'Ashfall' }),
      session: { id: session.id, title: 'Session 1', resumed: false }
    });
    await expect(context.tools.execute('get_play_status', {})).resolves.toEqual({
      campaign: expect.objectContaining({ id: context.campaignId }),
      session: { id: session.id, title: 'Session 1' },
      characterDraft: null
    });
  });

  it('keeps the live session it opened when called again, with its turn in progress', async () => {
    const context = await openWithCampaign();
    await context.tools.execute('import_character', { templateId: 'apprentice-scout' });
    const first = await context.tools.execute('open_session', {});
    await context.tools.execute('advance_time', { unit: 'minute', amount: 10 });

    const again = await context.tools.execute('open_session', {});
    await context.tools.execute('advance_time', { unit: 'minute', amount: 10 });

    expect(again).toEqual({
      ...first,
      session: expect.objectContaining({ resumed: true })
    });
    // The second change ran in the implicit turn the first opened: the live session is the same.
    expect(countRows(context, 'turns')).toEqual({ count: 1 });
    expect(countRows(context, 'sessions')).toEqual({ count: 1 });
  });

  it("opens the campaign's next session when the one it holds ended elsewhere", async () => {
    const context = await openWithCampaign();
    await context.tools.execute('import_character', { templateId: 'apprentice-scout' });
    const first = openedSession.parse(await context.tools.execute('open_session', {}));
    await context.commandBus.execute(
      new EndSessionCommand({
        campaignId: context.campaignId,
        system: PIN,
        sessionId: first.session.id
      })
    );

    const next = await context.tools.execute('open_session', {});

    expect(next).toMatchObject({ session: { title: 'Session 2', resumed: false } });
    expect(openedSession.parse(next).session.id).not.toBe(first.session.id);
  });

  it('shows nothing played on a new connection', async () => {
    const { tools } = await openHostConnection();

    await expect(tools.execute('get_play_status', {})).resolves.toEqual({
      campaign: null,
      session: null,
      characterDraft: null
    });
  });
});
