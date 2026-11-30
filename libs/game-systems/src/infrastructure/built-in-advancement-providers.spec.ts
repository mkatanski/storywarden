import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { AdvancementProviders } from '@storywarden/characters';
import { srd5eV1Provider } from '@storywarden/plugin-srd5e-v1';
import { BuiltInAdvancementProviders } from './built-in-advancement-providers';

describe('BuiltInAdvancementProviders', () => {
  it('registers the provider of the srd5e-v1 plugin under its id, with its lookup checked', () => {
    const { registry } = new BuiltInAdvancementProviders();

    expect(Object.keys(registry)).toEqual(['srd5e_v1']);
    expect(registry.srd5e_v1).toMatchObject({
      id: srd5eV1Provider.id,
      version: srd5eV1Provider.version
    });
    expect(() =>
      registry.srd5e_v1?.compile({
        characterId: 'pc_1',
        sheetVersion: 1,
        moduleSheet: {},
        config: { canonicalAdvancementPath: '/mechanics/advancement' },
        lookup: {}
      })
    ).toThrow(/Invalid lookup for advancement-derived-state provider srd5e_v1/);
  });

  it("implements characters' AdvancementProviders port", () => {
    expect(new BuiltInAdvancementProviders()).toBeInstanceOf(AdvancementProviders);
  });
});
