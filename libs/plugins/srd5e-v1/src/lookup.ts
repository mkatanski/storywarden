import { z } from 'zod';
import type {
  AdvancementCompendium,
  AdvancementState,
  ProviderAdvancementView
} from '@storywarden/characters';
import type { PackScopedRef } from '@storywarden/shared/domain';
import {
  createCompendiumReader,
  type Srd5eBackground,
  type Srd5eClass,
  type Srd5eFeature,
  type Srd5eItem,
  type Srd5eSkill,
  type Srd5eSpecies,
  type Srd5eSpell,
  type Srd5eSubclass
} from './compendium-reader';
import { classNameFromSheet } from './sheet-readers';

type TrackLookupInput = {
  trackId: string;
  rank?: number;
  selections: PackScopedRef[];
  breakpointIds: string[];
};

type GrantedAccessLookupInput = {
  advancementState: AdvancementState;
  providerAdvancementView: ProviderAdvancementView;
  moduleSheet?: Record<string, unknown>;
};

// A lookup is a set of functions, so the schema can only check that each one is there; their
// signatures are checked by TypeScript where a lookup is written.
function lookupFunction<TFunction extends (...args: never[]) => unknown>(name: string) {
  return z.custom<TFunction>((value) => typeof value === 'function', {
    error: `${name} must be a function`
  });
}

export const srd5eLookupSchema = z.object({
  resolveTrackRef: lookupFunction<(track: TrackLookupInput) => PackScopedRef>('resolveTrackRef'),
  resolveGrantedAccess:
    lookupFunction<(input: GrantedAccessLookupInput) => PackScopedRef[]>('resolveGrantedAccess'),
  characterClass: lookupFunction<(nameOrId: string) => Srd5eClass>('characterClass'),
  subclass: lookupFunction<(id: string) => Srd5eSubclass>('subclass'),
  species: lookupFunction<(nameOrId: string) => Srd5eSpecies>('species'),
  background: lookupFunction<(nameOrId: string) => Srd5eBackground>('background'),
  feature: lookupFunction<(id: string) => Srd5eFeature>('feature'),
  item: lookupFunction<(id: string) => Srd5eItem>('item'),
  findItem: lookupFunction<(id: string) => Srd5eItem | undefined>('findItem'),
  spell: lookupFunction<(id: string) => Srd5eSpell>('spell'),
  skills: lookupFunction<() => Srd5eSkill[]>('skills')
});

/**
 * How the `srd5e_v1` provider reads a module's classes, subclasses, species, backgrounds,
 * features, items, spells and skills, and which refs a character's advancement grants.
 */
export type Srd5eLookup = z.infer<typeof srd5eLookupSchema>;

/**
 * The lookup the `srd5e_v1` provider compiles with, read from the compendium of the module that
 * names it. A track with a subclass selection belongs to the subclass's class, and a character's
 * class grants the spells its record offers.
 */
export function createSrd5eV1Lookup(compendium: AdvancementCompendium): Srd5eLookup {
  const reader = createCompendiumReader(compendium);

  return {
    resolveTrackRef(track) {
      const subclassId = track.selections.find((selection) => selection.kind === 'subclass')?.id;

      return subclassId
        ? { kind: 'class', id: reader.subclass(subclassId).classId }
        : { kind: 'advancement_track', id: track.trackId };
    },
    resolveGrantedAccess(input) {
      const className = classNameFromSheet(input.moduleSheet ?? {});

      return className ? reader.characterClass(className).offeredSpells : [];
    },
    characterClass: reader.characterClass,
    subclass: reader.subclass,
    species: reader.species,
    background: reader.background,
    feature: reader.feature,
    item: reader.item,
    findItem: reader.findItem,
    spell: reader.spell,
    skills: reader.skills
  };
}
