import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { EndSessionCommand } from '@storywarden/campaigns';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext,
  type LiveSessionContext
} from '../../testing/live-session-context';
import { NoCampaignDraftError } from '../studio/no-campaign-draft.error';
import { SubmitCampaignDraftCommand } from './submit-campaign-draft.command';

afterEach(closeLiveSessionContexts);

/** Every path under the campaign's folder, where the studio writes its drafts. */
async function listCampaignFiles(dataDir: string) {
  const entries = await fs.readdir(path.join(dataDir, 'campaigns', 'default-campaign'), {
    recursive: true
  });

  return entries.sort();
}

function campaignDraftedEvents({ storage, session }: LiveSessionContext) {
  return storage.eventLog
    .listRecent(session.sessionId, 10)
    .filter((event) => event.kind === 'campaign_drafted');
}

describe('SubmitCampaignDraftHandler', () => {
  it('writes a submitted draft, promotes it into the canon and logs campaign_drafted, without the runtime', async () => {
    const context = await openLiveSessionContext();
    const { dataDir, storage, commandBus, session, scripted } = context;
    const draftFile = path.join(
      dataDir,
      'campaigns',
      'default-campaign',
      'the-bell-of-tides',
      'campaign.md'
    );

    const result = await commandBus.execute(
      new SubmitCampaignDraftCommand(session, 'mysterious ruins', {
        title: 'The Bell of Tides',
        synopsis: 'A ruined abbey calls from below the marsh.'
      })
    );

    expect(result).toEqual({
      title: 'The Bell of Tides',
      slug: 'the-bell-of-tides',
      files: [draftFile],
      canonPromoted: true,
      canonEntryId: expect.any(String)
    });
    await expect(fs.readFile(draftFile, 'utf8')).resolves.toBe(
      '# The Bell of Tides\n\nA ruined abbey calls from below the marsh.\n'
    );
    expect(storage.campaign.canon.listByCampaign('default-campaign')).toEqual([
      expect.objectContaining({
        id: result.canonEntryId,
        kind: 'campaign_draft',
        title: 'The Bell of Tides'
      })
    ]);
    expect(campaignDraftedEvents(context)).toEqual([
      expect.objectContaining({
        visibility: 'public',
        turnId: null,
        payload: {
          canonEntryId: result.canonEntryId,
          canonPromoted: true,
          files: [draftFile],
          slug: 'the-bell-of-tides',
          theme: 'mysterious ruins',
          title: 'The Bell of Tides'
        }
      })
    ]);
    expect(scripted.generateRequests).toEqual([]);
  });

  it('logs the trimmed theme', async () => {
    const context = await openLiveSessionContext();

    await context.commandBus.execute(
      new SubmitCampaignDraftCommand(context.session, ' mysterious ruins  ', {
        title: 'The Bell of Tides',
        synopsis: 'A ruined abbey.'
      })
    );

    expect(campaignDraftedEvents(context)).toEqual([
      expect.objectContaining({ payload: expect.objectContaining({ theme: 'mysterious ruins' }) })
    ]);
  });

  it('refuses a blank theme, and promotes, writes and logs nothing', async () => {
    const context = await openLiveSessionContext();
    const { dataDir, storage, commandBus, session } = context;
    const campaignFilesBefore = await listCampaignFiles(dataDir);

    await expect(
      commandBus.execute(
        new SubmitCampaignDraftCommand(session, '  ', {
          title: 'The Bell of Tides',
          synopsis: 'A ruined abbey.'
        })
      )
    ).rejects.toThrow('Campaign draft theme cannot be blank');
    expect(storage.campaign.canon.listByCampaign('default-campaign')).toEqual([]);
    await expect(listCampaignFiles(dataDir)).resolves.toEqual(campaignFilesBefore);
    expect(campaignDraftedEvents(context)).toEqual([]);
  });

  it('refuses a session that ended, and promotes, writes and logs nothing', async () => {
    const context = await openLiveSessionContext();
    const { dataDir, storage, commandBus, session } = context;
    await commandBus.execute(new EndSessionCommand(session));
    const campaignFilesBefore = await listCampaignFiles(dataDir);

    await expect(
      commandBus.execute(
        new SubmitCampaignDraftCommand(session, 'mysterious ruins', {
          title: 'The Bell of Tides',
          synopsis: 'A ruined abbey.'
        })
      )
    ).rejects.toThrow(`Session ${session.sessionId} has ended`);
    expect(storage.campaign.canon.listByCampaign('default-campaign')).toEqual([]);
    await expect(listCampaignFiles(dataDir)).resolves.toEqual(campaignFilesBefore);
    expect(campaignDraftedEvents(context)).toEqual([]);
  });

  it.each<{ submission: string; draft: unknown }>([
    { submission: 'reply text that is not JSON', draft: 'Title: The Bell of Tides' },
    { submission: 'a draft without a synopsis', draft: { title: 'The Bell of Tides' } },
    { submission: 'a blank title', draft: { title: ' ', synopsis: 'A ruined abbey.' } }
  ])(
    'promotes, writes and logs nothing for $submission, and answers with the one no-draft error',
    async ({ draft }) => {
      const context = await openLiveSessionContext();
      const { dataDir, storage, commandBus, session } = context;
      const campaignFilesBefore = await listCampaignFiles(dataDir);
      const submitted = commandBus.execute(
        new SubmitCampaignDraftCommand(session, 'mysterious ruins', draft)
      );

      await expect(submitted).rejects.toThrow(NoCampaignDraftError);
      await expect(submitted).rejects.toThrow(/^Campaign studio did not return a draft$/);
      expect(storage.campaign.canon.listByCampaign('default-campaign')).toEqual([]);
      await expect(listCampaignFiles(dataDir)).resolves.toEqual(campaignFilesBefore);
      expect(campaignDraftedEvents(context)).toEqual([]);
    }
  );
});
