import type { PackScopedRef } from '@storywarden/shared/domain';
import type { Srd5eSpecies } from './compendium-reader';
import type { Srd5eLookup } from './lookup';
import { backgroundFromSheet } from './sheet-readers';

/**
 * What a character's origin grants: the features of its species and the feats of the background
 * its sheet names, as the compendium records them.
 */
export function originGrantedAccess(input: {
  lookup: Srd5eLookup;
  species: Srd5eSpecies | undefined;
  moduleSheet: Record<string, unknown>;
}): PackScopedRef[] {
  const background = backgroundFromSheet(input.moduleSheet);

  return [
    ...(input.species?.grantedFeatures ?? []),
    ...(background ? input.lookup.background(background).grantedFeats : [])
  ];
}

export function dedupeRefs(refs: PackScopedRef[]) {
  const seen = new Set<string>();

  return refs.filter((ref) => {
    const key = `${ref.kind}:${ref.id}`;

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}
