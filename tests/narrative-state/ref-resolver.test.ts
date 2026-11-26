import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createNarrativeRefRepository } from '../../src/db/repositories/narrative-ref-repository.js';
import { createNarrativeRefResolver } from '../../src/narrative-state/ref-resolver.js';

function seedResolverHarness() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const narrativeRefs = createNarrativeRefRepository(db);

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
    resolver: createNarrativeRefResolver({
      campaignId,
      campaigns,
      characters,
      narrativeRefs
    })
  };
}

describe('createNarrativeRefResolver', () => {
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
    ).toThrowError(`Narrative ref not found: campaign:${otherCampaignId}`);

    expect(() =>
      resolver.assertResolvable({
        kind: 'character',
        id: 'pc_2'
      })
    ).toThrowError('Narrative ref not found: character:pc_2');

    expect(() =>
      resolver.assertResolvable({
        kind: 'npc',
        id: 'retired_scout'
      })
    ).toThrowError('Narrative ref not found: npc:retired_scout');

    expect(() =>
      resolver.assertResolvable({
        kind: 'location',
        id: 'missing_location'
      })
    ).toThrowError('Narrative ref not found: location:missing_location');

    expect(() =>
      resolver.assertResolvable({
        kind: 'campaign',
        id: campaignId + '_missing'
      })
    ).toThrowError(`Narrative ref not found: campaign:${campaignId}_missing`);
  });
});
