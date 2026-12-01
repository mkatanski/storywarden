import { Injectable } from '@nestjs/common';
import type { CampaignContext } from '@storywarden/shared/domain';
import { getPointer } from '@storywarden/shared/util';
import type { CharactersSystem } from '../ports/characters-system-source.port';
import type { RuntimeCharacterRecord } from '../../domain/character.types';
import type { OwnedCollection } from '../../domain/owned-collection';
import { OwnedCollections } from '../owned-collections/owned-collections';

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

/**
 * Grants the items and prepares the powers the system's seed paths name on the sheet, one change
 * of the character's owned collection at a time, in the order the seeds name them. Each change
 * goes through the module's rules, so a sheet whose seeds break them fails the character's write
 * with the rules' reason.
 */
@Injectable()
export class RuntimeCollectionSeeder {
  constructor(private readonly ownedCollections: OwnedCollections) {}

  /** The collections each change saved, whose events the caller publishes; none when nothing was seeded. */
  seedFromSheet(
    campaign: CampaignContext,
    system: CharactersSystem,
    character: RuntimeCharacterRecord
  ): OwnedCollection[] {
    const { ownedCollections } = this;
    const seedConfig = system.character.runtimeCollections;
    const changed: OwnedCollection[] = [];

    if (!seedConfig) {
      return changed;
    }

    const owner = { kind: 'character' as const, id: character.id };

    for (const seed of seedConfig.itemSeeds) {
      for (const itemId of readSeedStringValues(getPointer(character.moduleSheet, seed.path))) {
        const granted = ownedCollections.grantItem({
          owner,
          itemRef: { kind: seed.kind, id: itemId },
          quantity: 1
        });

        changed.push(granted.collection);

        if (seed.location !== 'carried') {
          changed.push(
            ownedCollections.setItemLocation(campaign, {
              itemInstanceId: granted.item.id,
              location: seed.location,
              ...(seed.assignmentKey ? { assignmentKey: seed.assignmentKey } : {})
            }).collection
          );
        }
      }
    }

    for (const seed of seedConfig.preparedPowerSeeds) {
      for (const powerId of readSeedStringValues(getPointer(character.moduleSheet, seed.path))) {
        changed.push(
          ownedCollections.preparePower(campaign, {
            owner,
            powerRef: { kind: seed.kind, id: powerId }
          }).collection
        );
      }
    }

    return changed;
  }
}
