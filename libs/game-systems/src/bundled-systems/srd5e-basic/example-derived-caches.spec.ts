import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { loadModuleExamples } from '../../testing/module-examples';
import {
  compileSrd5eBasicSheet,
  creatureDerivedCache,
  examplesRoot,
  recordData
} from '../../testing/srd5e-basic';

// An example seeds each character's derived cache by hand, because the example harness runs the
// tools on it without the provider. This spec keeps every authored value equal to what the
// srd5e_v1 provider compiles from the character's sheet, so a change to the provider or the
// compendium that changes a value, or the cache's shape, fails here until the examples follow.
//
// A character named after a creature record stands in for that creature, because the harness runs
// against character subjects only (the module README says so). Its sheet's class is a vehicle, so
// its cache is not compiled: its hit points and Armor Class are what the provider computes for an
// encounter entity of that creature, and the rest is what the example authors on purpose (no class
// feature uses, no spell slots).

const characters = loadModuleExamples(examplesRoot).flatMap((example) =>
  example.characters.map((character) => ({ example: example.id, ...character }))
);

describe('srd5e-basic examples', () => {
  it('has characters to compare', () => {
    expect(characters.length).toBeGreaterThan(0);
  });

  it.each(characters)(
    "authors $example's $id derived cache as the provider or its creature record gives it",
    ({ id, moduleSheet, derivedCache }) => {
      if (!recordData('creature', id)) {
        expect(compileSrd5eBasicSheet(moduleSheet).derivedCacheView).toMatchObject(derivedCache);
        return;
      }

      expect(derivedCache.defense).toEqual(creatureDerivedCache(id).defense);
    }
  );
});
