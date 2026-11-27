import { z } from 'zod';
import type { AdvancementState } from '#domains/actors/advancement/types.js';
import type { PackScopedRef } from '#domains/rules/types.js';
import type { ProviderAdvancementView } from '#domains/actors/advancement/types.js';
import { classNameFromSheet } from './sheet-readers.js';

type TrackLookupInput = {
  trackId: string;
  rank?: number;
  selections: PackScopedRef[];
  breakpointIds: string[];
};

type NumericScaleLookupInput = { scaleId: string; rank: number };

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

export const dnd5eSrdLookupSchema = z.object({
  resolveTrackRef: lookupFunction<(track: TrackLookupInput) => PackScopedRef>('resolveTrackRef'),
  resolveNumericScale:
    lookupFunction<(input: NumericScaleLookupInput) => number>('resolveNumericScale'),
  resolveGrantedAccess:
    lookupFunction<(input: GrantedAccessLookupInput) => PackScopedRef[]>('resolveGrantedAccess')
});

/** How the `dnd5e_srd_v1` provider reads authored class, scaling and granted-feature data. */
export type Dnd5eSrdLookup = z.infer<typeof dnd5eSrdLookupSchema>;

const clericSpellIds = [
  'guidance',
  'light',
  'resistance',
  'sacred_flame',
  'spare_the_dying',
  'thaumaturgy',
  'bane',
  'bless',
  'command',
  'cure_wounds',
  'detect_magic',
  'guiding_bolt',
  'healing_word',
  'shield_of_faith',
  'aid',
  'hold_person',
  'lesser_restoration',
  'prayer_of_healing',
  'spiritual_weapon',
  'zone_of_truth'
];

export function createDnd5eSrdV1DefaultLookup(): Dnd5eSrdLookup {
  return {
    resolveTrackRef(track) {
      const subclassId = track.selections.find((selection) => selection.kind === 'subclass')?.id;

      if (subclassId === 'champion') {
        return { kind: 'class', id: 'fighter' };
      }

      if (subclassId === 'life_domain') {
        return { kind: 'class', id: 'cleric' };
      }

      return { kind: 'advancement_track', id: track.trackId };
    },
    resolveNumericScale({ scaleId, rank }) {
      return scaleId === 'proficiency_bonus' && rank >= 1 && rank <= 3 ? 2 : 0;
    },
    resolveGrantedAccess(input) {
      if (classNameFromSheet(input.moduleSheet ?? {}) !== 'Cleric') {
        return [];
      }

      return clericSpellIds.map((id) => ({ kind: 'spell', id }));
    }
  };
}
