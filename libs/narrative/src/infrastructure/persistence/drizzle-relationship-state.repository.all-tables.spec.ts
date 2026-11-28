import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { DrizzleCampaignRepository } from '@storywarden/campaigns/testing';
import { DrizzleNarrativeConsequenceRepository } from './drizzle-narrative-consequence.repository';
import { DrizzleNarrativeRefRepository } from './drizzle-narrative-ref.repository';
import { DrizzleNarrativeThreadRepository } from './drizzle-narrative-thread.repository';
import { DrizzleRelationshipStateRepository } from './drizzle-relationship-state.repository';
import { drizzleDatabaseOn } from '@storywarden/core/testing';

function seedNarrativeStateRepos() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const drizzle = drizzleDatabaseOn(db);

  const campaigns = new DrizzleCampaignRepository(drizzle);
  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });

  return {
    campaignId,
    consequenceRepo: new DrizzleNarrativeConsequenceRepository(drizzle),
    narrativeRefRepo: new DrizzleNarrativeRefRepository(drizzle),
    relationshipRepo: new DrizzleRelationshipStateRepository(drizzle),
    threadRepo: new DrizzleNarrativeThreadRepository(drizzle)
  };
}

describe('narrative state repositories', () => {
  it('stores campaign-scoped narrative refs with explicit ref columns', () => {
    const { campaignId, narrativeRefRepo } = seedNarrativeStateRepos();

    narrativeRefRepo.upsert({
      campaignId,
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Warden Elsa',
      status: 'active',
      metadataJson: JSON.stringify({ role: 'quartermaster' })
    });

    narrativeRefRepo.upsert({
      campaignId,
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Quartermaster Elsa',
      status: 'retired',
      metadataJson: JSON.stringify({ role: 'retired quartermaster' })
    });

    narrativeRefRepo.upsert({
      campaignId,
      refKind: 'location',
      refId: 'broken_watchtower',
      displayName: 'Broken Watchtower',
      status: 'active',
      metadataJson: JSON.stringify({ region: 'north road' })
    });
    narrativeRefRepo.updateStatus({
      campaignId,
      refKind: 'location',
      refId: 'broken_watchtower',
      status: 'retired'
    });

    expect(narrativeRefRepo.get(campaignId, 'npc', 'warden_elsa')).toEqual(
      expect.objectContaining({
        campaignId,
        refKind: 'npc',
        refId: 'warden_elsa',
        displayName: 'Quartermaster Elsa',
        status: 'retired',
        metadataJson: JSON.stringify({ role: 'retired quartermaster' })
      })
    );

    expect(narrativeRefRepo.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({
        campaignId,
        refKind: 'location',
        refId: 'broken_watchtower',
        status: 'retired'
      }),
      expect.objectContaining({
        campaignId,
        refKind: 'npc',
        refId: 'warden_elsa'
      })
    ]);
  });

  it('upserts relationship edges by natural key, returns the canonical row, and supports explicit promotion and status updates', () => {
    const { campaignId, relationshipRepo } = seedNarrativeStateRepos();

    const first = relationshipRepo.upsert({
      id: 'rel_1',
      campaignId,
      kind: 'trust',
      sourceRefKind: 'organization',
      sourceRefId: 'road_wardens',
      targetRefKind: 'faction',
      targetRefId: 'north_road_union',
      summary: 'Elsa trusts Nim after the rescue.',
      visibility: 'public',
      promotion: 'none',
      status: 'active',
      strengthValue: 2
    });

    const second = relationshipRepo.upsert({
      id: 'rel_2',
      campaignId,
      kind: 'trust',
      sourceRefKind: 'organization',
      sourceRefId: 'road_wardens',
      targetRefKind: 'faction',
      targetRefId: 'north_road_union',
      summary: 'Elsa now trusts Nim with supply routes.',
      visibility: 'owner_audit',
      promotion: 'gm_context',
      status: 'active',
      rankKey: 'trusted'
    });

    relationshipRepo.updatePromotion(first.id, 'mechanical_candidate');
    relationshipRepo.updateStatus(first.id, 'superseded');

    expect(first).toEqual(
      expect.objectContaining({
        id: 'rel_1',
        sourceRefKind: 'organization',
        targetRefKind: 'faction'
      })
    );
    expect(second).toEqual(
      expect.objectContaining({
        id: 'rel_1',
        summary: 'Elsa now trusts Nim with supply routes.',
        visibility: 'owner_audit',
        promotion: 'gm_context',
        rankKey: 'trusted'
      })
    );
    expect(relationshipRepo.get('rel_2')).toBeNull();

    expect(relationshipRepo.get('rel_1')).toEqual(
      expect.objectContaining({
        id: 'rel_1',
        campaignId,
        kind: 'trust',
        sourceRefKind: 'organization',
        sourceRefId: 'road_wardens',
        targetRefKind: 'faction',
        targetRefId: 'north_road_union',
        summary: 'Elsa now trusts Nim with supply routes.',
        visibility: 'owner_audit',
        promotion: 'mechanical_candidate',
        status: 'superseded',
        strengthValue: null,
        rankKey: 'trusted'
      })
    );

    expect(relationshipRepo.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({
        id: 'rel_1',
        promotion: 'mechanical_candidate',
        status: 'superseded'
      })
    ]);
  });

  it('stores narrative consequences with detail json and optional subject and target refs', () => {
    const { campaignId, consequenceRepo } = seedNarrativeStateRepos();

    consequenceRepo.create({
      id: 'con_1',
      campaignId,
      kind: 'favor_owed',
      subjectRefKind: 'organization',
      subjectRefId: 'road_wardens',
      targetRefKind: 'faction',
      targetRefId: 'north_road_union',
      scope: 'campaign',
      summary: 'Elsa owes Nim a favor.',
      detailJson: JSON.stringify({ debt: 'safe passage', severity: 'minor' }),
      visibility: 'owner_audit',
      promotion: 'none',
      status: 'active'
    });

    consequenceRepo.create({
      id: 'con_2',
      campaignId,
      kind: 'shrine_restored',
      scope: 'session',
      summary: 'The shrine is partially restored.',
      detailJson: JSON.stringify({ phase: 'partial' }),
      visibility: 'public',
      promotion: 'gm_context',
      status: 'resolved'
    });

    consequenceRepo.updatePromotion('con_1', 'mechanical_candidate');
    consequenceRepo.updateStatus('con_1', 'superseded');

    expect(consequenceRepo.get('con_1')).toEqual(
      expect.objectContaining({
        id: 'con_1',
        campaignId,
        kind: 'favor_owed',
        subjectRefKind: 'organization',
        subjectRefId: 'road_wardens',
        targetRefKind: 'faction',
        targetRefId: 'north_road_union',
        scope: 'campaign',
        summary: 'Elsa owes Nim a favor.',
        detailJson: JSON.stringify({ debt: 'safe passage', severity: 'minor' }),
        visibility: 'owner_audit',
        promotion: 'mechanical_candidate',
        status: 'superseded'
      })
    );

    expect(consequenceRepo.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({
        id: 'con_2',
        scope: 'session',
        subjectRefKind: null,
        targetRefKind: null
      }),
      expect.objectContaining({
        id: 'con_1',
        scope: 'campaign',
        subjectRefKind: 'organization',
        targetRefKind: 'faction'
      })
    ]);
  });

  it('stores narrative threads with explicit lifecycle and promotion updates', () => {
    const { campaignId, threadRepo } = seedNarrativeStateRepos();

    threadRepo.create({
      id: 'thr_1',
      campaignId,
      kind: 'unresolved_debt',
      title: 'Debt to the watchtower',
      subjectRefKind: 'organization',
      subjectRefId: 'road_wardens',
      targetRefKind: 'faction',
      targetRefId: 'north_road_union',
      summary: 'Nim promised to return with timber.',
      visibility: 'reveal_later',
      promotion: 'none',
      status: 'open'
    });

    threadRepo.update({
      id: 'thr_1',
      title: 'Debt to the tower wardens',
      summary: 'Nim still owes the wardens timber and labor.',
      status: 'advanced'
    });
    threadRepo.updatePromotion('thr_1', 'gm_context');
    threadRepo.updateStatus('thr_1', 'resolved');

    expect(threadRepo.get('thr_1')).toEqual(
      expect.objectContaining({
        id: 'thr_1',
        campaignId,
        kind: 'unresolved_debt',
        title: 'Debt to the tower wardens',
        subjectRefKind: 'organization',
        subjectRefId: 'road_wardens',
        targetRefKind: 'faction',
        targetRefId: 'north_road_union',
        summary: 'Nim still owes the wardens timber and labor.',
        visibility: 'reveal_later',
        promotion: 'gm_context',
        status: 'resolved'
      })
    );

    expect(threadRepo.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({
        id: 'thr_1',
        promotion: 'gm_context',
        status: 'resolved'
      })
    ]);
  });
});
