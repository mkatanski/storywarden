import { describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { loadModuleExamples } from '../../testing/module-examples';
import { compileSrd5eBasicSheet, examplesRoot, recordData } from '../../testing/srd5e-basic';

// An example seeds each character's derived cache by hand, because the example harness runs the
// tools on it without the provider. This spec keeps every authored value equal to what the
// srd5e_v1 provider compiles from the character's sheet, so a change to the provider or the
// compendium that changes a value, or the cache's shape, fails here until the examples follow.
//
// A character named after a creature record stands in for that creature, because the harness runs
// against character subjects only (the module README says so). Its hit points and Armor Class are
// the creature's stat block, which no class compiles; the rest of its cache is compiled as any
// sheet's.

const creatureDefense = z.object({
  armorClass: z.number(),
  hitPoints: z.object({ average: z.number() })
});

const characters = loadModuleExamples(examplesRoot).flatMap((example) =>
  example.characters.map((character) => ({ example: example.id, ...character }))
);

describe('srd5e-basic examples', () => {
  it('has characters to compare', () => {
    expect(characters.length).toBeGreaterThan(0);
  });

  it.each(characters)(
    "authors $example's $id derived cache as the provider compiles it",
    ({ id, moduleSheet, derivedCache }) => {
      const compiled = compileSrd5eBasicSheet(moduleSheet).derivedCacheView;
      const creature = recordData('creature', id);

      if (!creature) {
        expect(compiled).toMatchObject(derivedCache);
        return;
      }

      const { defense, ...rest } = derivedCache;
      const statBlock = creatureDefense.parse(creature);

      expect(compiled).toMatchObject(rest);
      expect(defense).toEqual({
        hitPointsMax: statBlock.hitPoints.average,
        armorClass: statBlock.armorClass
      });
    }
  );
});
