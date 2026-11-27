import { describe, it, vi } from 'vitest';
import { expect } from '../../../support/expect.js';
import { CompendiumBlueprints } from '#domains/actors/encounter-entities/compendium-blueprints.js';
import type { CompendiumRecord, RulesService } from '#domains/rules/rules-service.js';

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

function blueprintsOver(entry: CompendiumRecord | null) {
  const getCompendiumEntry = vi.fn((): CompendiumRecord | null => entry);
  const rules: Pick<RulesService, 'getCompendiumEntry'> = { getCompendiumEntry };

  return {
    getCompendiumEntry,
    blueprints: new CompendiumBlueprints(rules, 'example-fantasy@0.2.0')
  };
}

describe('CompendiumBlueprints', () => {
  it("builds the blueprint from the entry in the campaign's pack", () => {
    const { getCompendiumEntry, blueprints } = blueprintsOver(record({ challenge: '1/4' }));

    expect(blueprints.resolve({ kind: 'creature', id: 'wolf' })).toEqual({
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
        blueprintsOver(record(data)).blueprints.resolve({ kind: 'creature', id: 'wolf' })
          .moduleState
      ).toEqual({});
    }
  });

  it('throws when the pack has no such entry', () => {
    const { blueprints } = blueprintsOver(null);

    expect(() => blueprints.resolve({ kind: 'creature', id: 'dragon' })).toThrow(
      'Encounter blueprint not found: creature:dragon'
    );
  });
});
