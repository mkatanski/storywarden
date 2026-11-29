import { describe, expect, it } from 'vitest';
import type { CampaignContext } from '@storywarden/shared/domain';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import { DrizzleCampaignRepository } from '@storywarden/campaigns/testing';
import { CharacterScope } from '@storywarden/characters';
import { DrizzleCharacterRepository } from '@storywarden/characters/testing';
import { RegisteredNarrativeRef } from '../domain/registered-narrative-ref';
import { TypedRef } from '../domain/value-objects/typed-ref';
import { DrizzleNarrativeRefRepository } from '../infrastructure/persistence/drizzle-narrative-ref.repository';
import { NarrativeRefResolver } from './narrative-ref-resolver';

function seedResolverHarness() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const drizzle = drizzleDatabaseOn(db);

  const campaigns = new DrizzleCampaignRepository(drizzle);
  const characters = new DrizzleCharacterRepository(drizzle);
  const narrativeRefs = new DrizzleNarrativeRefRepository(drizzle);

  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });
  const otherCampaignId = campaigns.create({
    name: 'Duskhollow',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });

  characters.upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      identity: { name: 'Nim' }
    },
    derivedCache: {}
  });
  // A character of the campaign pinned to another version of its module is out of its scope.
  characters.upsert({
    id: 'pc_other_version',
    campaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '9.9.9',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      identity: { name: 'Ash' }
    },
    derivedCache: {}
  });
  characters.upsert({
    id: 'pc_2',
    campaignId: otherCampaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      identity: { name: 'Vey' }
    },
    derivedCache: {}
  });

  narrativeRefs.save(
    RegisteredNarrativeRef.restore({
      campaignId,
      refKind: 'npc',
      refId: 'warden_elsa',
      displayName: 'Warden Elsa',
      status: 'active',
      metadataJson: JSON.stringify({ role: 'quartermaster' })
    })
  );
  narrativeRefs.save(
    RegisteredNarrativeRef.restore({
      campaignId,
      refKind: 'location',
      refId: 'broken_watchtower',
      displayName: 'Broken Watchtower',
      status: 'active',
      metadataJson: JSON.stringify({ region: 'north road' })
    })
  );
  narrativeRefs.save(
    RegisteredNarrativeRef.restore({
      campaignId,
      refKind: 'npc',
      refId: 'retired_scout',
      displayName: 'Retired Scout',
      status: 'retired',
      metadataJson: JSON.stringify({})
    })
  );

  const campaign: CampaignContext = {
    campaignId,
    system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' }
  };

  return {
    campaign,
    campaignId,
    otherCampaignId,
    resolver: new NarrativeRefResolver(campaigns, new CharacterScope(characters), narrativeRefs)
  };
}

describe('NarrativeRefResolver', () => {
  it('resolves campaign, same-campaign characters, and active campaign-local refs', () => {
    const { campaign, campaignId, resolver } = seedResolverHarness();

    expect(
      resolver.assertResolvable(campaign, {
        kind: 'campaign',
        id: campaignId
      })
    ).toEqual({
      kind: 'campaign',
      id: campaignId
    });

    expect(
      resolver.assertResolvable(campaign, {
        kind: 'character',
        id: 'pc_1'
      })
    ).toEqual({
      kind: 'character',
      id: 'pc_1'
    });

    expect(
      resolver.assertResolvable(campaign, {
        kind: 'npc',
        id: 'warden_elsa'
      })
    ).toEqual({
      kind: 'npc',
      id: 'warden_elsa'
    });

    expect(
      resolver.assertResolvable(campaign, {
        kind: 'location',
        id: 'broken_watchtower'
      })
    ).toEqual({
      kind: 'location',
      id: 'broken_watchtower'
    });
  });

  it('rejects out-of-campaign, out-of-scope, missing, and retired refs', () => {
    const { campaign, campaignId, otherCampaignId, resolver } = seedResolverHarness();

    expect(() =>
      resolver.assertResolvable(campaign, {
        kind: 'campaign',
        id: otherCampaignId
      })
    ).toThrow(`Narrative ref not found: campaign:${otherCampaignId}`);

    expect(() =>
      resolver.assertResolvable(campaign, {
        kind: 'character',
        id: 'pc_2'
      })
    ).toThrow('Narrative ref not found: character:pc_2');

    expect(() =>
      resolver.assertResolvable(campaign, {
        kind: 'character',
        id: 'pc_other_version'
      })
    ).toThrow('Narrative ref not found: character:pc_other_version');

    expect(() =>
      resolver.assertResolvable(campaign, {
        kind: 'npc',
        id: 'retired_scout'
      })
    ).toThrow('Narrative ref not found: npc:retired_scout');

    expect(() =>
      resolver.assertResolvable(campaign, {
        kind: 'location',
        id: 'missing_location'
      })
    ).toThrow('Narrative ref not found: location:missing_location');

    expect(() =>
      resolver.assertResolvable(campaign, {
        kind: 'campaign',
        id: campaignId + '_missing'
      })
    ).toThrow(`Narrative ref not found: campaign:${campaignId}_missing`);
  });

  it('resolves a ref into a typed ref, and no ref into none', () => {
    const { campaign, resolver } = seedResolverHarness();

    expect(resolver.resolve(campaign, { kind: 'npc', id: 'warden_elsa' })).toEqual(
      TypedRef.of({ kind: 'npc', id: 'warden_elsa' })
    );
    expect(resolver.resolve(campaign, undefined)).toBeUndefined();
    expect(() => resolver.resolve(campaign, { kind: 'npc', id: 'retired_scout' })).toThrow(
      'Narrative ref not found: npc:retired_scout'
    );
  });
});
