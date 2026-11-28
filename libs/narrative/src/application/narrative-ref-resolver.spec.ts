import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { gameDatabaseOn } from '@storywarden/core/testing';
import { SqliteCampaignRepository } from '@storywarden/campaigns/testing';
import { SqliteCharacterRepository } from '@storywarden/characters/testing';
import { SqliteNarrativeRefRepository } from '../infrastructure/persistence/sqlite-narrative-ref.repository';
import { NarrativeRefResolver } from './narrative-ref-resolver';

function seedResolverHarness() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = new SqliteCampaignRepository(db);
  const characters = new SqliteCharacterRepository(gameDatabaseOn(db));
  const narrativeRefs = new SqliteNarrativeRefRepository(db);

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

  narrativeRefs.upsert({
    campaignId,
    refKind: 'npc',
    refId: 'warden_elsa',
    displayName: 'Warden Elsa',
    status: 'active',
    metadataJson: JSON.stringify({ role: 'quartermaster' })
  });
  narrativeRefs.upsert({
    campaignId,
    refKind: 'location',
    refId: 'broken_watchtower',
    displayName: 'Broken Watchtower',
    status: 'active',
    metadataJson: JSON.stringify({ region: 'north road' })
  });
  narrativeRefs.upsert({
    campaignId,
    refKind: 'npc',
    refId: 'retired_scout',
    displayName: 'Retired Scout',
    status: 'retired',
    metadataJson: JSON.stringify({})
  });

  return {
    campaignId,
    otherCampaignId,
    resolver: new NarrativeRefResolver({
      campaignId,
      campaigns,
      characters,
      narrativeRefs
    })
  };
}

describe('NarrativeRefResolver', () => {
  it('resolves campaign, same-campaign characters, and active campaign-local refs', () => {
    const { campaignId, resolver } = seedResolverHarness();

    expect(
      resolver.assertResolvable({
        kind: 'campaign',
        id: campaignId
      })
    ).toEqual({
      kind: 'campaign',
      id: campaignId
    });

    expect(
      resolver.assertResolvable({
        kind: 'character',
        id: 'pc_1'
      })
    ).toEqual({
      kind: 'character',
      id: 'pc_1'
    });

    expect(
      resolver.assertResolvable({
        kind: 'npc',
        id: 'warden_elsa'
      })
    ).toEqual({
      kind: 'npc',
      id: 'warden_elsa'
    });

    expect(
      resolver.assertResolvable({
        kind: 'location',
        id: 'broken_watchtower'
      })
    ).toEqual({
      kind: 'location',
      id: 'broken_watchtower'
    });
  });

  it('rejects out-of-campaign, missing, and retired refs', () => {
    const { campaignId, otherCampaignId, resolver } = seedResolverHarness();

    expect(() =>
      resolver.assertResolvable({
        kind: 'campaign',
        id: otherCampaignId
      })
    ).toThrow(`Narrative ref not found: campaign:${otherCampaignId}`);

    expect(() =>
      resolver.assertResolvable({
        kind: 'character',
        id: 'pc_2'
      })
    ).toThrow('Narrative ref not found: character:pc_2');

    expect(() =>
      resolver.assertResolvable({
        kind: 'npc',
        id: 'retired_scout'
      })
    ).toThrow('Narrative ref not found: npc:retired_scout');

    expect(() =>
      resolver.assertResolvable({
        kind: 'location',
        id: 'missing_location'
      })
    ).toThrow('Narrative ref not found: location:missing_location');

    expect(() =>
      resolver.assertResolvable({
        kind: 'campaign',
        id: campaignId + '_missing'
      })
    ).toThrow(`Narrative ref not found: campaign:${campaignId}_missing`);
  });
});
