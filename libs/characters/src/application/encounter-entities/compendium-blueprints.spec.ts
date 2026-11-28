import { describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import type { CompendiumRecord } from '@storywarden/rules';
import { DrizzleRulesRepository } from '@storywarden/rules/testing';
import { CompendiumBlueprints } from './compendium-blueprints';
import { charactersCampaign } from '../../testing/characters-contexts';
import { charactersSystem, StaticCharactersSystemSource } from '../../testing/characters-systems';

const campaign = charactersCampaign('campaign-1');

function record(data: unknown): CompendiumRecord {
  return {
    kind: 'creature',
    id: 'wolf',
    name: 'Wolf',
    aliases: [],
    summary: 'A pack hunter.',
    tags: [],
    facets: [],
    linkedRules: [],
    relationships: [],
    source: [{ sourceId: 'srd', citation: 'SRD 5.1' }],
    data
  };
}

/** Blueprints of the campaign's `example-fantasy@0.2.0` pack, whose compendium holds `entry`. */
function blueprintsOver(entry: CompendiumRecord | null) {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const rules = new DrizzleRulesRepository(drizzleDatabaseOn(db));
  const getCompendiumEntry = vi
    .spyOn(rules, 'getCompendiumEntry')
    .mockImplementation((): CompendiumRecord | null => entry);

  return {
    getCompendiumEntry,
    blueprints: new CompendiumBlueprints(
      rules,
      new StaticCharactersSystemSource(charactersSystem())
    )
  };
}

describe('CompendiumBlueprints', () => {
  it("builds the blueprint from the entry in the campaign's pack", () => {
    const { getCompendiumEntry, blueprints } = blueprintsOver(record({ challenge: '1/4' }));

    expect(blueprints.resolve(campaign, { kind: 'creature', id: 'wolf' })).toEqual({
      name: 'Wolf',
      summary: ['A pack hunter.'],
      moduleState: { challenge: '1/4' }
    });
    expect(getCompendiumEntry).toHaveBeenCalledWith({
      packId: 'example-fantasy@0.2.0',
      kind: 'creature',
      idOrName: 'wolf'
    });
  });

  it('gives an empty module state when the entry data is not an object', () => {
    for (const data of [undefined, null, 7, 'wolf', ['a']]) {
      expect(
        blueprintsOver(record(data)).blueprints.resolve(campaign, { kind: 'creature', id: 'wolf' })
          .moduleState
      ).toEqual({});
    }
  });

  it('throws when the pack has no such entry', () => {
    const { blueprints } = blueprintsOver(null);

    expect(() => blueprints.resolve(campaign, { kind: 'creature', id: 'dragon' })).toThrow(
      'Encounter blueprint not found: creature:dragon'
    );
  });
});
