import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { NarrativeThread } from '../../domain/narrative-thread';
import { closeNarrative, openNarrative } from '../../testing/narrative-fixture';
import { GetNarrativeContextQuery } from './get-narrative-context.query';

afterEach(closeNarrative);

describe('GetNarrativeContextHandler', () => {
  it("projects the campaign's open state around the scene into the packet's narrative section", async () => {
    const fixture = await openNarrative();

    for (const [id, status] of [
      ['thr-open', 'open'],
      ['thr-closed', 'closed']
    ] as const) {
      fixture.threads.add(
        NarrativeThread.restore({
          id,
          campaignId: fixture.campaignId,
          kind: 'omen',
          title: 'Smoke on the water',
          subjectRefKind: 'npc',
          subjectRefId: 'seer',
          targetRefKind: null,
          targetRefId: null,
          summary: 'The omen keeps returning.',
          visibility: 'public',
          promotion: 'gm_context',
          status
        })
      );
    }

    await expect(
      fixture.queryBus.execute(
        new GetNarrativeContextQuery(fixture.campaign, {
          sceneRefIds: { npcIds: ['seer'], locationId: null },
          partyCharacterIds: [],
          perCategoryLimit: 3
        })
      )
    ).resolves.toEqual({
      relationships: [],
      consequences: [],
      threads: [expect.objectContaining({ id: 'thr-open', status: 'open' })],
      promotedContext: [
        {
          stateId: 'thr-open',
          stateType: 'thread',
          kind: 'omen',
          summary: 'The omen keeps returning.',
          visibility: 'public',
          promotion: 'gm_context'
        }
      ]
    });
  });
});
