import { afterEach, describe, expect, it } from 'vitest';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { buildCampaignDraftBrief } from '../studio/campaign-draft-brief';
import { GetCampaignDraftBriefQuery } from './get-campaign-draft-brief.query';

afterEach(closeLiveSessionContexts);

describe('GetCampaignDraftBriefHandler', () => {
  it("briefs a draft of the trimmed theme in the campaign's play mode, without the runtime", async () => {
    const { queryBus, session, scripted } = await openLiveSessionContext({
      request: { playMode: 'mixed' }
    });

    await expect(
      queryBus.execute(new GetCampaignDraftBriefQuery(session, '  storm frontier\n'))
    ).resolves.toEqual(buildCampaignDraftBrief({ theme: 'storm frontier', playMode: 'mixed' }));
    expect(scripted.generateRequests).toEqual([]);
  });

  it.each(['', '  \t'])('refuses a blank theme (%j)', async (theme) => {
    const { queryBus, session } = await openLiveSessionContext();

    await expect(queryBus.execute(new GetCampaignDraftBriefQuery(session, theme))).rejects.toThrow(
      'Campaign draft theme cannot be blank'
    );
  });

  it('refuses a campaign that does not exist', async () => {
    const { queryBus, session } = await openLiveSessionContext();

    await expect(
      queryBus.execute(
        new GetCampaignDraftBriefQuery({ ...session, campaignId: 'no-such-campaign' }, 'ruins')
      )
    ).rejects.toThrow('Missing campaign: no-such-campaign');
  });
});
