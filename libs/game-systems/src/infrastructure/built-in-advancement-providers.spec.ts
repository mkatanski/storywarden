import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { AdvancementProviders } from '@storywarden/characters';
import { dnd5eSrdV1Provider } from '@storywarden/plugin-dnd5e-srd-v1';
import { BuiltInAdvancementProviders } from './built-in-advancement-providers';

describe('BuiltInAdvancementProviders', () => {
  it('registers the provider of the dnd5e-srd-v1 plugin under its id, with its lookup checked', () => {
    const { registry } = new BuiltInAdvancementProviders();

    expect(Object.keys(registry)).toEqual(['dnd5e_srd_v1']);
    expect(registry.dnd5e_srd_v1).toMatchObject({
      id: dnd5eSrdV1Provider.id,
      version: dnd5eSrdV1Provider.version
    });
    expect(() =>
      registry.dnd5e_srd_v1?.compile({
        characterId: 'pc_1',
        sheetVersion: 1,
        moduleSheet: {},
        config: { canonicalAdvancementPath: '/mechanics/advancement' },
        lookup: {}
      })
    ).toThrow(/Invalid lookup for advancement-derived-state provider dnd5e_srd_v1/);
  });

  it("implements characters' AdvancementProviders port", () => {
    expect(new BuiltInAdvancementProviders()).toBeInstanceOf(AdvancementProviders);
  });
});
