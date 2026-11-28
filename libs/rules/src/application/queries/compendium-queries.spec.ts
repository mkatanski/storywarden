import { afterEach, describe, it, vi } from 'vitest';
import type { CampaignContext } from '@storywarden/shared/domain';
import { expect } from '@storywarden/shared/testing';
import { closeRules, openRules } from '../../testing/rules-fixture';
import { GetCompendiumEntryQuery } from './get-compendium-entry.query';
import { GetCompendiumRecordsQuery } from './get-compendium-records.query';
import { GetPlayBundleQuery } from './get-play-bundle.query';
import { GetRelatedRecordsQuery } from './get-related-records.query';

afterEach(closeRules);

/** The pack of the module the static system source serves by default, which the campaign pins. */
const packId = 'example-fantasy@0.2.0';

const campaign: CampaignContext = {
  campaignId: 'campaign-1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' }
};

const emberDart = {
  kind: 'spell',
  id: 'ember_dart',
  name: 'Ember Dart',
  aliases: [],
  summary: 'A dart of flame.',
  tags: ['fire'],
  facets: [{ key: 'level', type: 'number' as const, value: 1 }],
  linkedRules: [],
  relationships: [],
  source: [],
  data: { damage: '1d10' }
};

/** The handlers on the bus, over a real repository whose lookups answer the canned results. */
async function setup() {
  const { queryBus, rules } = await openRules();
  const related = {
    relationship: {
      kind: 'available_to',
      source: { kind: 'spell', id: 'ember_dart' },
      target: { kind: 'class', id: 'mage' },
      qualifiers: []
    },
    record: emberDart
  };
  const bundle = {
    recipeId: 'spell_use',
    focusRefs: [{ kind: 'spell', id: 'ember_dart' }],
    records: [emberDart],
    rulesSections: [],
    relationships: []
  };

  return {
    queryBus,
    related,
    bundle,
    getCompendiumEntry: vi.spyOn(rules, 'getCompendiumEntry').mockReturnValue(emberDart),
    searchCompendium: vi.spyOn(rules, 'searchCompendium').mockReturnValue([emberDart]),
    getRelated: vi.spyOn(rules, 'getRelated').mockReturnValue([related]),
    buildPlayBundle: vi.spyOn(rules, 'buildPlayBundle').mockReturnValue(bundle)
  };
}

describe('the compendium queries', () => {
  it('pass the pinned pack id with the request', async () => {
    const fixture = await setup();
    const { queryBus } = fixture;

    await expect(
      queryBus.execute(
        new GetCompendiumEntryQuery(campaign, { kind: 'spell', idOrName: 'Ember Dart' })
      )
    ).resolves.toEqual(emberDart);
    expect(fixture.getCompendiumEntry).toHaveBeenCalledWith({
      packId,
      kind: 'spell',
      idOrName: 'Ember Dart'
    });

    await expect(
      queryBus.execute(
        new GetCompendiumRecordsQuery(campaign, {
          kind: 'spell',
          query: 'fire',
          filters: [{ key: 'level', equals: 1 }]
        })
      )
    ).resolves.toEqual([emberDart]);
    expect(fixture.searchCompendium).toHaveBeenCalledWith({
      packId,
      kind: 'spell',
      query: 'fire',
      filters: [{ key: 'level', equals: 1 }]
    });

    await expect(
      queryBus.execute(
        new GetRelatedRecordsQuery(campaign, {
          ref: { kind: 'class', id: 'mage' },
          direction: 'reverse',
          relationshipKinds: ['available_to'],
          targetKinds: ['spell'],
          limit: 3
        })
      )
    ).resolves.toEqual([fixture.related]);
    expect(fixture.getRelated).toHaveBeenCalledWith({
      packId,
      ref: { kind: 'class', id: 'mage' },
      direction: 'reverse',
      relationshipKinds: ['available_to'],
      targetKinds: ['spell'],
      limit: 3
    });

    await expect(
      queryBus.execute(
        new GetPlayBundleQuery(campaign, {
          recipeId: 'spell_use',
          focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
        })
      )
    ).resolves.toEqual(fixture.bundle);
    expect(fixture.buildPlayBundle).toHaveBeenCalledWith({
      packId,
      recipeId: 'spell_use',
      focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
    });
  });

  it('read the pinned pack even when a request carries a pack id of its own', async () => {
    const fixture = await setup();
    const { queryBus } = fixture;
    // Not literals, so TypeScript lets each request carry a property its type does not name.
    const entryRequest = { kind: 'spell', idOrName: 'Ember Dart', packId: 'other@1.0.0' };
    const recordsRequest = { kind: 'spell', packId: 'other@1.0.0' };
    const relatedRequest = { ref: { kind: 'class', id: 'mage' }, packId: 'other@1.0.0' };
    const bundleRequest = { recipeId: 'spell_use', focusRefs: [], packId: 'other@1.0.0' };

    await queryBus.execute(new GetCompendiumEntryQuery(campaign, entryRequest));
    await queryBus.execute(new GetCompendiumRecordsQuery(campaign, recordsRequest));
    await queryBus.execute(new GetRelatedRecordsQuery(campaign, relatedRequest));
    await queryBus.execute(new GetPlayBundleQuery(campaign, bundleRequest));

    expect(fixture.getCompendiumEntry).toHaveBeenCalledWith({ ...entryRequest, packId });
    expect(fixture.searchCompendium).toHaveBeenCalledWith({ ...recordsRequest, packId });
    expect(fixture.getRelated).toHaveBeenCalledWith({ ...relatedRequest, packId });
    expect(fixture.buildPlayBundle).toHaveBeenCalledWith({ ...bundleRequest, packId });
  });

  it("return the pinned pack's record, not another pack's, for a request that names the other pack", async () => {
    const { queryBus, rules } = await openRules();
    const mage = (summary: string) => ({
      kind: 'class',
      id: 'mage',
      name: 'Mage',
      aliases: [],
      summary,
      tags: [],
      facets: [],
      linkedRules: [],
      relationships: [],
      source: [{ sourceId: 'core', citation: 'Core Rules' }],
      data: {}
    });
    const definitions = {
      kinds: [{ id: 'class', dataSchema: 'schemas/class.yaml' }],
      relationshipKinds: []
    };
    rules.indexPack({
      id: packId,
      system: 'example-fantasy',
      version: '0.2.0',
      sections: [],
      compendium: { definitions, records: [mage('The pinned mage.')], recipes: [] }
    });
    rules.indexPack({
      id: 'other@1.0.0',
      system: 'other',
      version: '1.0.0',
      sections: [],
      compendium: { definitions, records: [mage("The other pack's mage.")], recipes: [] }
    });
    const request = { kind: 'class', idOrName: 'mage', packId: 'other@1.0.0' };

    await expect(
      queryBus.execute(new GetCompendiumEntryQuery(campaign, request))
    ).resolves.toMatchObject({ summary: 'The pinned mage.' });
  });

  it('answer null when the pack has no such entry or recipe', async () => {
    const fixture = await setup();
    fixture.getCompendiumEntry.mockReturnValue(null);
    fixture.buildPlayBundle.mockReturnValue(null);

    await expect(
      fixture.queryBus.execute(
        new GetCompendiumEntryQuery(campaign, { kind: 'spell', idOrName: 'Nope' })
      )
    ).resolves.toBeNull();
    await expect(
      fixture.queryBus.execute(
        new GetPlayBundleQuery(campaign, { recipeId: 'spell_use', focusRefs: [] })
      )
    ).resolves.toBeNull();
  });

  it('fail when the campaign is pinned to a module the system source does not serve', async () => {
    const { queryBus } = await setup();

    await expect(
      queryBus.execute(
        new GetCompendiumEntryQuery(
          { ...campaign, system: { systemModuleId: 'other', systemModuleVersion: '9.9.9' } },
          { kind: 'spell', idOrName: 'Ember Dart' }
        )
      )
    ).rejects.toThrow('No system module other@9.9.9 in this spec');
  });
});
