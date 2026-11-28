import { describe, it } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import { dnd5eSrdV1Provider } from '@storywarden/plugin-dnd5e-srd-v1';
import { BuiltInAdvancementProviders } from '../built-in-advancement-providers';
import { createGameSystemRegistry } from '../../testing/providers';
import { RegistryCharacterRulesLookups } from './registry-character-rules-lookups';

const dnd5eBasic = { systemModuleId: 'dnd5e-basic', systemModuleVersion: '1.0.0' };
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
    // dnd5e-basic names dnd5e_srd_v1, whose default lookup scales the proficiency bonus.
    const lookup = dnd5eSrdV1Provider.lookupSchema.parse(
      defined(
        createRulesLookups().advancementDerivedStateLookup(dnd5eBasic),
        'dnd5e-basic advancement lookup'
      )
    );

    expect(lookup.resolveNumericScale({ scaleId: 'proficiency_bonus', rank: 1 })).toBe(2);
  });

  it('serves no advancement lookup for a module without an advancement provider', () => {
    expect(createRulesLookups().advancementDerivedStateLookup(exampleFantasy)).toBeUndefined();
  });

  it('serves no legality rules for owned items and prepared powers', () => {
    const rulesLookups = createRulesLookups();

    expect(rulesLookups.ownedRuntimeCollectionsLookup()).toBeUndefined();
  });
});
