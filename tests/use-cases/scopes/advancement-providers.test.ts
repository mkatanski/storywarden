import { describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { builtInAdvancementProviders } from '#use-cases/scopes/advancement-providers.js';
import { dnd5eSrdV1Provider } from '#plugins/dnd5e-srd-v1/index.js';

describe('builtInAdvancementProviders', () => {
  it('registers the provider of the dnd5e-srd-v1 plugin under its id, with its lookup checked', () => {
    expect(Object.keys(builtInAdvancementProviders)).toEqual(['dnd5e_srd_v1']);
    expect(builtInAdvancementProviders.dnd5e_srd_v1).toMatchObject({
      id: dnd5eSrdV1Provider.id,
      version: dnd5eSrdV1Provider.version
    });
    expect(() =>
      builtInAdvancementProviders.dnd5e_srd_v1?.compile({
        characterId: 'pc_1',
        sheetVersion: 1,
        moduleSheet: {},
        config: { canonicalAdvancementPath: '/mechanics/advancement' },
        lookup: {}
      })
    ).toThrow(/Invalid lookup for advancement-derived-state provider dnd5e_srd_v1/);
  });
});
