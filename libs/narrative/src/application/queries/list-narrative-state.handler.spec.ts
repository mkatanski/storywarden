import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { NarrativeThread } from '../../domain/narrative-thread';
import { closeNarrative, openNarrative } from '../../testing/narrative-fixture';
import { ListNarrativeStateQuery } from './list-narrative-state.query';

afterEach(closeNarrative);

describe('ListNarrativeStateHandler', () => {
  it("lists the campaign's states by category, and no other campaign's", async () => {
    const fixture = await openNarrative();
    const otherCampaignId = fixture.campaigns.create({
      name: 'Duskhollow',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });

    for (const [id, campaignId] of [
      ['thr-1', fixture.campaignId],
      ['thr-2', otherCampaignId]
    ]) {
      fixture.threads.add(
        NarrativeThread.restore({
          id,
          campaignId,
          kind: 'omen',
          title: 'Smoke on the water',
          subjectRefKind: null,
          subjectRefId: null,
          targetRefKind: null,
          targetRefId: null,
          summary: 'The omen keeps returning.',
          visibility: 'public',
          promotion: 'none',
          status: 'open'
        })
      );
    }

    await expect(
      fixture.queryBus.execute(new ListNarrativeStateQuery(fixture.campaign))
    ).resolves.toEqual({
      relationships: [],
      consequences: [],
      threads: [expect.objectContaining({ id: 'thr-1', campaignId: fixture.campaignId })]
    });
  });
});
