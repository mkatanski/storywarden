import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expectTypeOf, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { WrittenCampaignDraft } from '@storywarden/campaigns';
import type { CampaignDraftResult } from '../api/views.types';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { DraftCampaignCommand } from './draft-campaign.command';

// The facade's result carries every field of the written draft, so a new one cannot be dropped.
expectTypeOf<keyof CampaignDraftResult>().toEqualTypeOf<keyof WrittenCampaignDraft>();

afterEach(closeLiveSessionContexts);

/** A live session of a `kids` campaign, whose draft agent answers `output`. */
async function openLiveSession(output: unknown) {
  const context = await openLiveSessionContext({ request: { playMode: 'kids' } });
  context.scripted.queueOutputs(output);

  return context;
}

/** Every path under the campaign's folder, where the studio writes its drafts. */
async function listCampaignFiles(dataDir: string) {
  const entries = await fs.readdir(path.join(dataDir, 'campaigns', 'default-campaign'), {
    recursive: true
  });

  return entries.sort();
}

describe('DraftCampaignHandler', () => {
  it("drafts in the campaign's play mode, promotes the draft into its canon and logs campaign_drafted", async () => {
    const { dataDir, storage, commandBus, session, scripted } = await openLiveSession({
      title: 'The Bell of Tides',
      synopsis: 'A ruined abbey calls from below the marsh.'
    });

    const result = await commandBus.execute(new DraftCampaignCommand(session, 'mysterious ruins'));

    expect(result).toEqual({
      title: 'The Bell of Tides',
      slug: 'the-bell-of-tides',
      files: [
        path.join(dataDir, 'campaigns', 'default-campaign', 'the-bell-of-tides', 'campaign.md')
      ],
      canonPromoted: true,
      canonEntryId: expect.any(String)
    });
    expect(scripted.generateRequests).toEqual([
      expect.objectContaining({
        input: expect.stringContaining('Match the requested play mode: kids.')
      })
    ]);
    expect(storage.campaign.canon.listByCampaign('default-campaign')).toEqual([
      expect.objectContaining({ kind: 'campaign_draft', title: 'The Bell of Tides' })
    ]);
    expect(
      storage.eventLog
        .listRecent(session.sessionId, 10)
        .filter((event) => event.kind === 'campaign_drafted')
    ).toEqual([
      expect.objectContaining({
        payload: {
          canonEntryId: result.canonEntryId,
          canonPromoted: true,
          files: result.files,
          slug: 'the-bell-of-tides',
          theme: 'mysterious ruins',
          title: 'The Bell of Tides'
        }
      })
    ]);
  });

  it.each<{ reply: string; output: unknown }>([
    // `generate` rejects this reply, because it fails the draft schema.
    { reply: 'a reply without a synopsis', output: { title: 'The Bell of Tides' } },
    { reply: 'a blank title and synopsis', output: { title: ' ', synopsis: ' ' } }
  ])('promotes, writes and logs nothing when the model returns $reply', async ({ output }) => {
    const { dataDir, storage, commandBus, session } = await openLiveSession(output);
    const campaignFilesBefore = await listCampaignFiles(dataDir);

    await expect(
      commandBus.execute(new DraftCampaignCommand(session, 'mysterious ruins'))
    ).rejects.toThrow('Campaign studio did not return a draft');
    expect(storage.campaign.canon.listByCampaign('default-campaign')).toEqual([]);
    await expect(listCampaignFiles(dataDir)).resolves.toEqual(campaignFilesBefore);
    expect(
      storage.eventLog
        .listRecent(session.sessionId, 10)
        .filter((event) => event.kind === 'campaign_drafted')
    ).toEqual([]);
  });
});
