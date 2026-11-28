import { describe, expect, it, vi } from 'vitest';
import type { CampaignContext } from '@storywarden/shared/domain';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import { NarrativeContextService } from './narrative-context.service';
import type { NarrativeConsequenceRepository } from './ports/narrative-consequence.repository';
import type { NarrativeThreadRepository } from './ports/narrative-thread.repository';
import type { RelationshipStateRepository } from './ports/relationship-state.repository';
import { DrizzleNarrativeConsequenceRepository } from '../infrastructure/persistence/drizzle-narrative-consequence.repository';
import { DrizzleNarrativeThreadRepository } from '../infrastructure/persistence/drizzle-narrative-thread.repository';
import { DrizzleRelationshipStateRepository } from '../infrastructure/persistence/drizzle-relationship-state.repository';

const campaign: CampaignContext = {
  campaignId: 'campaign-1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' }
};

/** What each repository lists for the campaign. */
type Listings = {
  relationships: Pick<RelationshipStateRepository, 'listByCampaign'>;
  consequences: Pick<NarrativeConsequenceRepository, 'listByCampaign'>;
  threads: Pick<NarrativeThreadRepository, 'listByCampaign'>;
};

/** The service over Drizzle repositories whose campaign listings return the rows of `listings`. */
function serviceListing(listings: Listings) {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const drizzle = drizzleDatabaseOn(db);
  const relationships = new DrizzleRelationshipStateRepository(drizzle);
  const consequences = new DrizzleNarrativeConsequenceRepository(drizzle);
  const threads = new DrizzleNarrativeThreadRepository(drizzle);

  vi.spyOn(relationships, 'listByCampaign').mockImplementation((campaignId) =>
    listings.relationships.listByCampaign(campaignId)
  );
  vi.spyOn(consequences, 'listByCampaign').mockImplementation((campaignId) =>
    listings.consequences.listByCampaign(campaignId)
  );
  vi.spyOn(threads, 'listByCampaign').mockImplementation((campaignId) =>
    listings.threads.listByCampaign(campaignId)
  );

  return new NarrativeContextService(relationships, consequences, threads);
}

describe('NarrativeContextService', () => {
  it('orders selected rows by projection preference, recency, and id instead of repository order', () => {
    const service = serviceListing({
      relationships: {
        listByCampaign: () => [
          {
            id: 'rel-campaign-newer',
            campaignId: 'campaign-1',
            kind: 'omen',
            sourceRefKind: 'campaign',
            sourceRefId: 'campaign-1',
            targetRefKind: 'campaign',
            targetRefId: 'campaign-1',
            summary: 'Newer campaign omen.',
            visibility: 'gm_hidden',
            promotion: 'gm_context',
            status: 'active',
            strengthValue: null,
            rankKey: null,
            createdAt: '2026-04-20T09:00:00.000Z',
            updatedAt: '2026-04-20T09:00:00.000Z'
          },
          {
            id: 'rel-relevant-z',
            campaignId: 'campaign-1',
            kind: 'trust',
            sourceRefKind: 'character',
            sourceRefId: 'pc-1',
            targetRefKind: 'npc',
            targetRefId: 'ferryman',
            summary: 'Relevant but not promoted, later id.',
            visibility: 'public',
            promotion: 'none',
            status: 'active',
            strengthValue: 2,
            rankKey: null,
            createdAt: '2026-04-20T08:00:00.000Z',
            updatedAt: '2026-04-20T08:00:00.000Z'
          },
          {
            id: 'rel-pr-later',
            campaignId: 'campaign-1',
            kind: 'trust',
            sourceRefKind: 'character',
            sourceRefId: 'pc-1',
            targetRefKind: 'npc',
            targetRefId: 'ferryman',
            summary: 'Relevant and promoted, most recent.',
            visibility: 'public',
            promotion: 'gm_context',
            status: 'active',
            strengthValue: 3,
            rankKey: null,
            createdAt: '2026-04-20T12:00:00.000Z',
            updatedAt: '2026-04-20T12:00:00.000Z'
          },
          {
            id: 'rel-pr-earlier',
            campaignId: 'campaign-1',
            kind: 'trust',
            sourceRefKind: 'character',
            sourceRefId: 'pc-1',
            targetRefKind: 'npc',
            targetRefId: 'ferryman',
            summary: 'Relevant and promoted, older.',
            visibility: 'public',
            promotion: 'gm_context',
            status: 'active',
            strengthValue: 1,
            rankKey: null,
            createdAt: '2026-04-20T11:00:00.000Z',
            updatedAt: '2026-04-20T11:00:00.000Z'
          },
          {
            id: 'rel-relevant-a',
            campaignId: 'campaign-1',
            kind: 'trust',
            sourceRefKind: 'character',
            sourceRefId: 'pc-1',
            targetRefKind: 'npc',
            targetRefId: 'ferryman',
            summary: 'Relevant but not promoted, same time earlier id.',
            visibility: 'public',
            promotion: 'none',
            status: 'active',
            strengthValue: 2,
            rankKey: null,
            createdAt: '2026-04-20T08:00:00.000Z',
            updatedAt: '2026-04-20T08:00:00.000Z'
          },
          {
            id: 'rel-campaign-older',
            campaignId: 'campaign-1',
            kind: 'omen',
            sourceRefKind: 'campaign',
            sourceRefId: 'campaign-1',
            targetRefKind: 'campaign',
            targetRefId: 'campaign-1',
            summary: 'Older campaign omen.',
            visibility: 'gm_hidden',
            promotion: 'gm_context',
            status: 'active',
            strengthValue: null,
            rankKey: null,
            createdAt: '2026-04-20T07:00:00.000Z',
            updatedAt: '2026-04-20T07:00:00.000Z'
          }
        ]
      },
      consequences: { listByCampaign: () => [] },
      threads: { listByCampaign: () => [] }
    });

    const context = service.buildNarrativeContext(campaign, {
      sceneRefIds: {
        npcIds: ['ferryman'],
        locationId: 'river-dock'
      },
      partyCharacterIds: ['pc-1'],
      perCategoryLimit: 4
    });

    expect(context.relationships.map((row) => row.id)).toEqual([
      'rel-pr-later',
      'rel-pr-earlier',
      'rel-relevant-a',
      'rel-campaign-newer'
    ]);
  });

  it('keeps directly relevant and campaign-wide promoted rows together under the bound', () => {
    const service = serviceListing({
      relationships: {
        listByCampaign: () => [
          {
            id: 'rel-4',
            campaignId: 'campaign-1',
            kind: 'omen',
            sourceRefKind: 'campaign',
            sourceRefId: 'campaign-1',
            targetRefKind: 'campaign',
            targetRefId: 'campaign-1',
            summary: 'A bad omen hangs over the campaign.',
            visibility: 'gm_hidden',
            promotion: 'gm_context',
            status: 'active',
            strengthValue: null,
            rankKey: null,
            createdAt: '2026-04-20T09:00:00.000Z',
            updatedAt: '2026-04-20T09:00:00.000Z'
          },
          {
            id: 'rel-3',
            campaignId: 'campaign-1',
            kind: 'rivalry',
            sourceRefKind: 'character',
            sourceRefId: 'pc-2',
            targetRefKind: 'npc',
            targetRefId: 'ferryman',
            summary: 'A rival scout also knows the ferryman.',
            visibility: 'public',
            promotion: 'none',
            status: 'active',
            strengthValue: 1,
            rankKey: null,
            createdAt: '2026-04-20T10:00:00.000Z',
            updatedAt: '2026-04-20T10:00:00.000Z'
          },
          {
            id: 'rel-2',
            campaignId: 'campaign-1',
            kind: 'debt',
            sourceRefKind: 'character',
            sourceRefId: 'pc-1',
            targetRefKind: 'npc',
            targetRefId: 'innkeeper',
            summary: 'The scout still owes the innkeeper.',
            visibility: 'public',
            promotion: 'gm_context',
            status: 'retired',
            strengthValue: null,
            rankKey: null,
            createdAt: '2026-04-20T11:00:00.000Z',
            updatedAt: '2026-04-20T11:00:00.000Z'
          },
          {
            id: 'rel-1',
            campaignId: 'campaign-1',
            kind: 'trust',
            sourceRefKind: 'character',
            sourceRefId: 'pc-1',
            targetRefKind: 'npc',
            targetRefId: 'ferryman',
            summary: 'The ferryman trusts the scout.',
            visibility: 'public',
            promotion: 'gm_context',
            status: 'active',
            strengthValue: 2,
            rankKey: null,
            createdAt: '2026-04-20T12:00:00.000Z',
            updatedAt: '2026-04-20T12:00:00.000Z'
          }
        ]
      },
      consequences: {
        listByCampaign: () => [
          {
            id: 'con-4',
            campaignId: 'campaign-1',
            kind: 'dark_portent',
            subjectRefKind: 'campaign',
            subjectRefId: 'campaign-1',
            targetRefKind: 'campaign',
            targetRefId: 'campaign-1',
            scope: 'campaign',
            summary: 'Storm signs darken every road.',
            detailJson: JSON.stringify({ severity: 'high' }),
            visibility: 'gm_hidden',
            promotion: 'gm_context',
            status: 'active',
            createdAt: '2026-04-20T08:00:00.000Z',
            updatedAt: '2026-04-20T08:00:00.000Z'
          },
          {
            id: 'con-3',
            campaignId: 'campaign-1',
            kind: 'alarm_raised',
            subjectRefKind: 'npc',
            subjectRefId: 'guard-captain',
            targetRefKind: 'location',
            targetRefId: 'watchtower',
            scope: 'scene',
            summary: 'The tower alarm rings.',
            detailJson: JSON.stringify({ severity: 'high' }),
            visibility: 'public',
            promotion: 'gm_context',
            status: 'resolved',
            createdAt: '2026-04-20T09:00:00.000Z',
            updatedAt: '2026-04-20T09:00:00.000Z'
          },
          {
            id: 'con-2',
            campaignId: 'campaign-1',
            kind: 'debt_clock',
            subjectRefKind: 'campaign',
            subjectRefId: 'campaign-1',
            targetRefKind: 'campaign',
            targetRefId: 'campaign-1',
            scope: 'campaign',
            summary: 'The baron will call in the debt soon.',
            detailJson: JSON.stringify({ urgency: 3 }),
            visibility: 'owner_audit',
            promotion: 'mechanical_candidate',
            status: 'active',
            createdAt: '2026-04-20T10:00:00.000Z',
            updatedAt: '2026-04-20T10:00:00.000Z'
          },
          {
            id: 'con-1',
            campaignId: 'campaign-1',
            kind: 'wanted_notice',
            subjectRefKind: 'character',
            subjectRefId: 'pc-1',
            targetRefKind: 'location',
            targetRefId: 'river-dock',
            scope: 'scene',
            summary: 'The dockmaster has posted a warning.',
            detailJson: JSON.stringify({ issuer: 'dockmaster' }),
            visibility: 'public',
            promotion: 'none',
            status: 'active',
            createdAt: '2026-04-20T12:00:00.000Z',
            updatedAt: '2026-04-20T12:00:00.000Z'
          }
        ]
      },
      threads: {
        listByCampaign: () => [
          {
            id: 'thread-5',
            campaignId: 'campaign-1',
            kind: 'mystery',
            title: 'Who opened the sluice gate?',
            subjectRefKind: 'location',
            subjectRefId: 'river-dock',
            targetRefKind: 'npc',
            targetRefId: 'ferryman',
            summary: 'The ferryman may know who sabotaged the gate.',
            visibility: 'public',
            promotion: 'none',
            status: 'open',
            createdAt: '2026-04-20T11:30:00.000Z',
            updatedAt: '2026-04-20T11:30:00.000Z'
          },
          {
            id: 'thread-4',
            campaignId: 'campaign-1',
            kind: 'vendetta',
            title: 'The rival scout',
            subjectRefKind: 'character',
            subjectRefId: 'pc-3',
            targetRefKind: 'npc',
            targetRefId: 'duelist',
            summary: 'Someone else holds the grudge.',
            visibility: 'public',
            promotion: 'none',
            status: 'open',
            createdAt: '2026-04-20T08:00:00.000Z',
            updatedAt: '2026-04-20T08:00:00.000Z'
          },
          {
            id: 'thread-3',
            campaignId: 'campaign-1',
            kind: 'mystery',
            title: 'The sealed archives',
            subjectRefKind: 'campaign',
            subjectRefId: 'campaign-1',
            targetRefKind: 'campaign',
            targetRefId: 'campaign-1',
            summary: 'The archives matter to the whole campaign.',
            visibility: 'gm_hidden',
            promotion: 'gm_context',
            status: 'open',
            createdAt: '2026-04-20T09:00:00.000Z',
            updatedAt: '2026-04-20T09:00:00.000Z'
          },
          {
            id: 'thread-2',
            campaignId: 'campaign-1',
            kind: 'mystery',
            title: 'Who opened the sluice gate?',
            subjectRefKind: 'location',
            subjectRefId: 'river-dock',
            targetRefKind: 'npc',
            targetRefId: 'ferryman',
            summary: 'The ferryman may know who sabotaged the gate.',
            visibility: 'public',
            promotion: 'none',
            status: 'advanced',
            createdAt: '2026-04-20T11:00:00.000Z',
            updatedAt: '2026-04-20T11:00:00.000Z'
          },
          {
            id: 'thread-1',
            campaignId: 'campaign-1',
            kind: 'debt',
            title: 'The closed debt',
            subjectRefKind: 'character',
            subjectRefId: 'pc-1',
            targetRefKind: 'npc',
            targetRefId: 'collector',
            summary: 'This debt is no longer active.',
            visibility: 'public',
            promotion: 'gm_context',
            status: 'closed',
            createdAt: '2026-04-20T12:00:00.000Z',
            updatedAt: '2026-04-20T12:00:00.000Z'
          }
        ]
      }
    });

    expect(
      service.buildNarrativeContext(campaign, {
        sceneRefIds: {
          npcIds: ['ferryman'],
          locationId: 'river-dock'
        },
        partyCharacterIds: ['pc-1'],
        perCategoryLimit: 2
      })
    ).toEqual({
      relationships: [
        expect.objectContaining({ id: 'rel-1' }),
        expect.objectContaining({ id: 'rel-4' })
      ],
      consequences: [
        expect.objectContaining({ id: 'con-1' }),
        expect.objectContaining({ id: 'con-2' })
      ],
      threads: [
        expect.objectContaining({ id: 'thread-5' }),
        expect.objectContaining({ id: 'thread-3' })
      ],
      promotedContext: [
        expect.objectContaining({
          stateId: 'rel-1',
          stateType: 'relationship',
          promotion: 'gm_context'
        }),
        expect.objectContaining({
          stateId: 'rel-4',
          stateType: 'relationship',
          promotion: 'gm_context'
        }),
        expect.objectContaining({
          stateId: 'con-2',
          stateType: 'consequence',
          promotion: 'mechanical_candidate'
        }),
        expect.objectContaining({
          stateId: 'thread-3',
          stateType: 'thread',
          promotion: 'gm_context'
        })
      ]
    });
  });

  it('keeps advanced threads in projected active thread context until they reach a terminal state', () => {
    const service = serviceListing({
      relationships: { listByCampaign: () => [] },
      consequences: { listByCampaign: () => [] },
      threads: {
        listByCampaign: () => [
          {
            id: 'thread-open',
            campaignId: 'campaign-1',
            kind: 'mystery',
            title: 'Open thread',
            subjectRefKind: 'location',
            subjectRefId: 'river-dock',
            targetRefKind: 'npc',
            targetRefId: 'ferryman',
            summary: 'This one is still open.',
            visibility: 'public',
            promotion: 'none',
            status: 'open',
            createdAt: '2026-04-20T12:00:00.000Z',
            updatedAt: '2026-04-20T12:00:00.000Z'
          },
          {
            id: 'thread-advanced',
            campaignId: 'campaign-1',
            kind: 'mystery',
            title: 'Advanced thread',
            subjectRefKind: 'location',
            subjectRefId: 'river-dock',
            targetRefKind: 'npc',
            targetRefId: 'ferryman',
            summary: 'This one has advanced but is still a live narrative thread.',
            visibility: 'public',
            promotion: 'gm_context',
            status: 'advanced',
            createdAt: '2026-04-20T13:00:00.000Z',
            updatedAt: '2026-04-20T13:00:00.000Z'
          }
        ]
      }
    });

    const context = service.buildNarrativeContext(campaign, {
      sceneRefIds: {
        npcIds: ['ferryman'],
        locationId: 'river-dock'
      },
      partyCharacterIds: [],
      perCategoryLimit: 3
    });

    expect(context.threads).toEqual([
      expect.objectContaining({ id: 'thread-advanced', status: 'advanced' }),
      expect.objectContaining({ id: 'thread-open', status: 'open' })
    ]);
    expect(context.promotedContext).toEqual([
      expect.objectContaining({
        stateId: 'thread-advanced',
        stateType: 'thread',
        promotion: 'gm_context'
      })
    ]);
  });

  it('keeps each narrative category bounded', () => {
    const service = serviceListing({
      relationships: {
        listByCampaign: () =>
          [1, 2, 3].map((index) => ({
            id: `rel-${index}`,
            campaignId: 'campaign-1',
            kind: 'trust',
            sourceRefKind: 'character',
            sourceRefId: 'pc-1',
            targetRefKind: 'npc',
            targetRefId: `npc-${index}`,
            summary: `Relationship ${index}`,
            visibility: 'public',
            promotion: 'none',
            status: 'active',
            strengthValue: index,
            rankKey: null,
            createdAt: `2026-04-20T0${index}:00:00.000Z`,
            updatedAt: `2026-04-20T0${index}:00:00.000Z`
          }))
      },
      consequences: {
        listByCampaign: () =>
          [1, 2, 3].map((index) => ({
            id: `con-${index}`,
            campaignId: 'campaign-1',
            kind: 'wanted_notice',
            subjectRefKind: 'character',
            subjectRefId: 'pc-1',
            targetRefKind: 'location',
            targetRefId: 'river-dock',
            scope: 'scene',
            summary: `Consequence ${index}`,
            detailJson: JSON.stringify({ index }),
            visibility: 'public',
            promotion: 'none',
            status: 'active',
            createdAt: `2026-04-20T0${index}:00:00.000Z`,
            updatedAt: `2026-04-20T0${index}:00:00.000Z`
          }))
      },
      threads: {
        listByCampaign: () =>
          [1, 2, 3].map((index) => ({
            id: `thread-${index}`,
            campaignId: 'campaign-1',
            kind: 'mystery',
            title: `Thread ${index}`,
            subjectRefKind: 'character',
            subjectRefId: 'pc-1',
            targetRefKind: 'location',
            targetRefId: 'river-dock',
            summary: `Thread ${index}`,
            visibility: 'public',
            promotion: 'none',
            status: 'open',
            createdAt: `2026-04-20T0${index}:00:00.000Z`,
            updatedAt: `2026-04-20T0${index}:00:00.000Z`
          }))
      }
    });

    const context = service.buildNarrativeContext(campaign, {
      sceneRefIds: {
        npcIds: [],
        locationId: 'river-dock'
      },
      partyCharacterIds: ['pc-1'],
      perCategoryLimit: 2
    });

    expect(context.relationships).toHaveLength(2);
    expect(context.consequences).toHaveLength(2);
    expect(context.threads).toHaveLength(2);
  });

  it('keeps projecting context when a consequence detailJson payload is malformed', () => {
    const service = serviceListing({
      relationships: { listByCampaign: () => [] },
      consequences: {
        listByCampaign: () => [
          {
            id: 'con-bad-json',
            campaignId: 'campaign-1',
            kind: 'wanted_notice',
            subjectRefKind: 'character',
            subjectRefId: 'pc-1',
            targetRefKind: 'location',
            targetRefId: 'river-dock',
            scope: 'scene',
            summary: 'The notice text is corrupted in storage.',
            detailJson: '{"bad"',
            visibility: 'public',
            promotion: 'none',
            status: 'active',
            createdAt: '2026-04-20T12:00:00.000Z',
            updatedAt: '2026-04-20T12:00:00.000Z'
          }
        ]
      },
      threads: { listByCampaign: () => [] }
    });

    const context = service.buildNarrativeContext(campaign, {
      sceneRefIds: {
        npcIds: [],
        locationId: 'river-dock'
      },
      partyCharacterIds: ['pc-1'],
      perCategoryLimit: 2
    });

    expect(context.consequences).toEqual([
      expect.objectContaining({
        id: 'con-bad-json',
        detail: null
      })
    ]);
  });
});
