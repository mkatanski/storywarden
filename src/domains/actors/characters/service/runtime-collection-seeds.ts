import { getPointer } from '#shared/json-pointer.js';
import type { CharacterServiceOptions, RuntimeCharacterRecord } from './types.js';

function readSeedStringValues(input: unknown) {
  if (typeof input === 'string' && input.trim().length > 0) {
    return [input];
  }

  if (!Array.isArray(input)) {
    return [];
  }

  return input.filter(
    (entry): entry is string => typeof entry === 'string' && entry.trim().length > 0
  );
}

/** Grants the items and prepares the powers the system's seed paths name on the sheet. */
export function seedOwnedRuntimeCollectionsFromSheet(input: {
  character: RuntimeCharacterRecord;
  options: Pick<CharacterServiceOptions, 'ownedRuntimeCollections' | 'system'>;
}) {
  const ownedRuntimeCollections = input.options.ownedRuntimeCollections;
  const seedConfig = input.options.system.character.runtimeCollections;

  if (!ownedRuntimeCollections || !seedConfig) {
    return false;
  }

  let seeded = false;
  const owner = { kind: 'character' as const, id: input.character.id };

  for (const seed of seedConfig.itemSeeds) {
    for (const itemId of readSeedStringValues(getPointer(input.character.moduleSheet, seed.path))) {
      const granted = ownedRuntimeCollections.grantItem({
        owner,
        itemRef: { kind: seed.kind, id: itemId },
        quantity: 1
      });

      if (seed.location !== 'carried') {
        ownedRuntimeCollections.setItemLocation({
          itemInstanceId: granted.id,
          location: seed.location,
          ...(seed.assignmentKey ? { assignmentKey: seed.assignmentKey } : {})
        });
      }

      seeded = true;
    }
  }

  for (const seed of seedConfig.preparedPowerSeeds) {
    for (const powerId of readSeedStringValues(
      getPointer(input.character.moduleSheet, seed.path)
    )) {
      ownedRuntimeCollections.preparePower({
        owner,
        powerRef: { kind: seed.kind, id: powerId }
      });
      seeded = true;
    }
  }

  return seeded;
}
