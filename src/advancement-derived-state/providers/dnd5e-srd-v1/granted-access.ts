import type { PackScopedRef } from '../../../capabilities/types.js';
import { backgroundIdFromSheet, speciesIdFromSheet } from './sheet-readers.js';

export function originGrantedAccess(moduleSheet: Record<string, unknown>): PackScopedRef[] {
  const speciesFeatureIds: Partial<Record<string, string[]>> = {
    human: ['human_resourceful', 'human_skillful', 'human_versatile_skilled'],
    dwarf: ['dwarven_resilience', 'dwarven_toughness', 'stonecunning'],
    halfling: ['halfling_brave', 'halfling_luck', 'halfling_nimbleness', 'naturally_stealthy'],
    orc: ['orc_adrenaline_rush', 'orc_darkvision', 'orc_relentless_endurance']
  };
  const backgroundFeatIds: Partial<Record<string, string>> = {
    acolyte: 'magic_initiate_cleric',
    criminal: 'alert',
    sage: 'magic_initiate_wizard',
    soldier: 'savage_attacker'
  };
  const speciesId = speciesIdFromSheet(moduleSheet);
  const backgroundId = backgroundIdFromSheet(moduleSheet);
  const speciesRefs =
    speciesFeatureIds[speciesId]?.map((id) => ({ kind: 'feature' as const, id })) ?? [];
  const backgroundFeatId = backgroundFeatIds[backgroundId];

  return [
    ...speciesRefs,
    ...(backgroundFeatId ? [{ kind: 'feat' as const, id: backgroundFeatId }] : [])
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
