import { describe, expect, it } from 'vitest';
import { defined } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { DrizzleCampaignRepository } from '@storywarden/campaigns/testing';
import { NarrativeConsequence } from '../../domain/narrative-consequence';
import { NarrativeThread } from '../../domain/narrative-thread';
import { RegisteredNarrativeRef } from '../../domain/registered-narrative-ref';
import { RelationshipState, type RelationshipStateData } from '../../domain/relationship-state';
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

/** Trust of the road wardens in the north road union, with `status`. */
function trustBetweenWardensAndUnion(
  campaignId: string,
  id: string,
  status: RelationshipStateData['status'] = 'active'
): RelationshipState {
  return RelationshipState.restore({
    id,
    campaignId,
    kind: 'trust',
    sourceRefKind: 'organization',
    sourceRefId: 'road_wardens',
    targetRefKind: 'faction',
    targetRefId: 'north_road_union',
    summary: 'Elsa trusts Nim after the rescue.',
    visibility: 'public',
    promotion: 'none',
    status,
    strengthValue: 2,
    rankKey: null
  });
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

  it('adds relationship edges, finds the active one by natural key, and stores updates, promotions and status changes by id', () => {
    const { campaignId, relationshipRepo } = seedNarrativeStateRepos();
    const naturalKey = {
      campaignId,
      kind: 'trust',
      source: { kind: 'organization', id: 'road_wardens' },
      target: { kind: 'faction', id: 'north_road_union' }
    };

    relationshipRepo.add(trustBetweenWardensAndUnion(campaignId, 'rel_1'));
    const first = relationshipRepo.get('rel_1');
    const updated = defined(relationshipRepo.loadActiveByNaturalKey(naturalKey));

    updated.update({ summary: 'Elsa now trusts Nim with supply routes.', rankKey: 'trusted' });
    relationshipRepo.save(updated);
    const second = relationshipRepo.get('rel_1');
    const resolved = defined(relationshipRepo.load('rel_1'));

    resolved.promote('mechanical_candidate');
    resolved.resolve('superseded', 'replaced');
    relationshipRepo.save(resolved);

    expect(first).toEqual(
      expect.objectContaining({
        id: 'rel_1',
        sourceRefKind: 'organization',
        targetRefKind: 'faction',
        summary: 'Elsa trusts Nim after the rescue.',
        strengthValue: 2
      })
    );
    expect(updated.id).toBe('rel_1');
    expect(second).toEqual(
      expect.objectContaining({
        id: 'rel_1',
        summary: 'Elsa now trusts Nim with supply routes.',
        strengthValue: null,
        rankKey: 'trusted'
      })
    );
    expect(relationshipRepo.loadActiveByNaturalKey({ ...naturalKey, kind: 'rivalry' })).toBeNull();
    expect(relationshipRepo.loadActiveByNaturalKey(naturalKey)).toBeNull();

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
        visibility: 'public',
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

  it('keeps one active relationship per natural key, next to the retired and superseded ones', () => {
    const { campaignId, relationshipRepo } = seedNarrativeStateRepos();
    const naturalKey = {
      campaignId,
      kind: 'trust',
      source: { kind: 'organization', id: 'road_wardens' },
      target: { kind: 'faction', id: 'north_road_union' }
    };

    relationshipRepo.add(trustBetweenWardensAndUnion(campaignId, 'rel_1', 'retired'));
    relationshipRepo.add(trustBetweenWardensAndUnion(campaignId, 'rel_2', 'superseded'));
    relationshipRepo.add(trustBetweenWardensAndUnion(campaignId, 'rel_3'));

    expect(() => {
      relationshipRepo.add(trustBetweenWardensAndUnion(campaignId, 'rel_4'));
    }).toThrow(
      'UNIQUE constraint failed: relationship_states.campaign_id, relationship_states.kind, ' +
        'relationship_states.source_ref_kind, relationship_states.source_ref_id, ' +
        'relationship_states.target_ref_kind, relationship_states.target_ref_id'
    );
    expect(defined(relationshipRepo.loadActiveByNaturalKey(naturalKey)).id).toBe('rel_3');
    expect(relationshipRepo.get('rel_4')).toBeNull();
    expect(
      relationshipRepo
        .listByCampaign(campaignId)
        .map(({ id, status }) => ({ id, status }))
        .sort((left, right) => left.id.localeCompare(right.id))
    ).toEqual([
      { id: 'rel_1', status: 'retired' },
      { id: 'rel_2', status: 'superseded' },
      { id: 'rel_3', status: 'active' }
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
