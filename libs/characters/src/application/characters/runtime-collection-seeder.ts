import { Injectable } from '@nestjs/common';
import type { CampaignContext } from '@storywarden/shared/domain';
import { getPointer } from '@storywarden/shared/util';
import type { CharactersSystem } from '../ports/characters-system-source.port';
import type { RuntimeCharacterRecord } from '../../domain/character.types';
import { OwnedRuntimeCollectionsService } from '../owned-collections/owned-runtime-collections.service';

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
@Injectable()
export class RuntimeCollectionSeeder {
  constructor(private readonly ownedRuntimeCollections: OwnedRuntimeCollectionsService) {}

  /** Whether anything was seeded. */
  seedFromSheet(
    campaign: CampaignContext,
    system: CharactersSystem,
    character: RuntimeCharacterRecord
  ): boolean {
    const { ownedRuntimeCollections } = this;
    const seedConfig = system.character.runtimeCollections;

    if (!seedConfig) {
      return false;
    }

    let seeded = false;
    const owner = { kind: 'character' as const, id: character.id };

    for (const seed of seedConfig.itemSeeds) {
      for (const itemId of readSeedStringValues(getPointer(character.moduleSheet, seed.path))) {
        const granted = ownedRuntimeCollections.grantItem({
          owner,
          itemRef: { kind: seed.kind, id: itemId },
          quantity: 1
        });

        if (seed.location !== 'carried') {
          ownedRuntimeCollections.setItemLocation(campaign, {
            itemInstanceId: granted.id,
            location: seed.location,
            ...(seed.assignmentKey ? { assignmentKey: seed.assignmentKey } : {})
          });
        }

        seeded = true;
      }
    }

    for (const seed of seedConfig.preparedPowerSeeds) {
      for (const powerId of readSeedStringValues(getPointer(character.moduleSheet, seed.path))) {
        ownedRuntimeCollections.preparePower(campaign, {
          owner,
          powerRef: { kind: seed.kind, id: powerId }
        });
        seeded = true;
      }
    }

    return seeded;
  }
}
