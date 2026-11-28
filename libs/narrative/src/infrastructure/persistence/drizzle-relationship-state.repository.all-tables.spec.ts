import { describe, expect, it } from 'vitest';
import { defined } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { DrizzleCampaignRepository } from '@storywarden/campaigns/testing';
import { NarrativeConsequence } from '../../domain/narrative-consequence';
import { NarrativeThread } from '../../domain/narrative-thread';
import { RegisteredNarrativeRef } from '../../domain/registered-narrative-ref';
import { RelationshipState } from '../../domain/relationship-state';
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

    narrativeRefRepo.save(
      RegisteredNarrativeRef.restore({
        campaignId,
        refKind: 'npc',
        refId: 'warden_elsa',
        displayName: 'Warden Elsa',
        status: 'active',
        metadataJson: JSON.stringify({ role: 'quartermaster' })
      })
    );

    narrativeRefRepo.save(
      RegisteredNarrativeRef.restore({
        campaignId,
        refKind: 'npc',
        refId: 'warden_elsa',
        displayName: 'Quartermaster Elsa',
        status: 'retired',
        metadataJson: JSON.stringify({ role: 'retired quartermaster' })
      })
    );

    narrativeRefRepo.save(
      RegisteredNarrativeRef.restore({
        campaignId,
        refKind: 'location',
        refId: 'broken_watchtower',
        displayName: 'Broken Watchtower',
        status: 'active',
        metadataJson: JSON.stringify({ region: 'north road' })
      })
    );
    narrativeRefRepo.save(
      RegisteredNarrativeRef.restore({
        campaignId,
        refKind: 'location',
        refId: 'broken_watchtower',
        displayName: 'Broken Watchtower',
        status: 'retired',
        metadataJson: JSON.stringify({ region: 'north road' })
      })
    );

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

    expect(defined(narrativeRefRepo.load(campaignId, 'npc', 'warden_elsa')).toData()).toEqual({
      campaignId,
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Quartermaster Elsa',
      status: 'retired',
      metadataJson: JSON.stringify({ role: 'retired quartermaster' })
    });
    expect(narrativeRefRepo.load(campaignId, 'npc', 'missing')).toBeNull();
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

  it('saves relationship edges by natural key, keeps the stored id, and stores promotion and status changes', () => {
    const { campaignId, relationshipRepo } = seedNarrativeStateRepos();
    const naturalKey = {
      campaignId,
      kind: 'trust',
      source: { kind: 'organization', id: 'road_wardens' },
      target: { kind: 'faction', id: 'north_road_union' }
    };

    relationshipRepo.save(
      RelationshipState.restore({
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
        strengthValue: 2,
        rankKey: null
      })
    );
    const first = relationshipRepo.get('rel_1');

    relationshipRepo.save(
      RelationshipState.restore({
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
        strengthValue: null,
        rankKey: 'trusted'
      })
    );
    const second = relationshipRepo.get('rel_1');
    const stored = defined(relationshipRepo.load('rel_1'));

    stored.promote('mechanical_candidate');
    stored.resolve('superseded', 'replaced');
    relationshipRepo.save(stored);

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
    expect(defined(relationshipRepo.loadByNaturalKey(naturalKey)).id).toBe('rel_1');
    expect(relationshipRepo.loadByNaturalKey({ ...naturalKey, kind: 'rivalry' })).toBeNull();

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

  it('stores narrative consequences with detail json and optional subject and target refs, and their promotions and resolutions', () => {
    const { campaignId, consequenceRepo } = seedNarrativeStateRepos();

    consequenceRepo.add(
      NarrativeConsequence.restore({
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
      })
    );

    consequenceRepo.add(
      NarrativeConsequence.restore({
        id: 'con_2',
        campaignId,
        kind: 'shrine_restored',
        subjectRefKind: null,
        subjectRefId: null,
        targetRefKind: null,
        targetRefId: null,
        scope: 'session',
        summary: 'The shrine is partially restored.',
        detailJson: JSON.stringify({ phase: 'partial' }),
        visibility: 'public',
        promotion: 'gm_context',
        status: 'resolved'
      })
    );

    const stored = defined(consequenceRepo.load('con_1'));

    stored.promote('mechanical_candidate');
    stored.resolve('superseded', 'replaced');
    consequenceRepo.save(stored);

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

  it('stores narrative threads, and their advances, promotions and resolutions', () => {
    const { campaignId, threadRepo } = seedNarrativeStateRepos();

    threadRepo.add(
      NarrativeThread.restore({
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
      })
    );

    const advanced = defined(threadRepo.load('thr_1'));

    advanced.advance({
      kind: 'unresolved_debt',
      title: 'Debt to the tower wardens',
      summary: 'Nim still owes the wardens timber and labor.',
      nextStatus: 'advanced'
    });
    threadRepo.save(advanced);

    const resolved = defined(threadRepo.load('thr_1'));

    expect(resolved.status).toBe('advanced');
    resolved.promote('gm_context');
    resolved.resolve('resolved', 'repaid');
    threadRepo.save(resolved);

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
