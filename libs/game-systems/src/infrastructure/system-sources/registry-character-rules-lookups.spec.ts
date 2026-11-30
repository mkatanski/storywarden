import { describe, it } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import { srd5eV1Provider } from '@storywarden/plugin-srd5e-v1';
import { BuiltInAdvancementProviders } from '../built-in-advancement-providers';
import { createGameSystemRegistry } from '../../testing/providers';
import { RegistryCharacterRulesLookups } from './registry-character-rules-lookups';

const srd5eBasic = { systemModuleId: 'srd5e-basic', systemModuleVersion: '1.0.0' };
const exampleFantasy = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

/** The lookups over the registry of the repository's `systems/` and the built-in providers. */
function createRulesLookups() {
  return new RegistryCharacterRulesLookups(
    createGameSystemRegistry(),
    new BuiltInAdvancementProviders()
  );
}

describe('RegistryCharacterRulesLookups', () => {
  it('serves the default lookup of the provider a pinned module names', () => {
    // srd5e-basic names srd5e_v1, whose default lookup scales the proficiency bonus.
    const lookup = srd5eV1Provider.lookupSchema.parse(
      defined(
        createRulesLookups().advancementDerivedStateLookup(srd5eBasic),
        'srd5e-basic advancement lookup'
      )
    );

    expect(lookup.resolveNumericScale({ scaleId: 'proficiency_bonus', rank: 1 })).toBe(2);
  });

  it('serves no advancement lookup for a module without an advancement provider', () => {
    expect(createRulesLookups().advancementDerivedStateLookup(exampleFantasy)).toBeUndefined();
  });
});
