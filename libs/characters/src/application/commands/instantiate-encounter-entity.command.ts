import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type {
  EntityBlueprintRef,
  InstantiatedEncounterEntity
} from '../../domain/encounter-entity.types';

/** What to bring into an encounter: a blueprint, with a name and a side when the GM gives them. */
export type InstantiateEncounterEntityInput = {
  encounterId: string;
  blueprintRef: EntityBlueprintRef;
  displayNameOverride?: string;
  sideKey?: string;
};

/**
 * Bring a compendium blueprint of the campaign's pinned module into an encounter as an entity, and
 * log it in the session's event log.
 */
export class InstantiateEncounterEntityCommand extends Command<InstantiatedEncounterEntity> {
  constructor(
    readonly session: SessionContext,
    readonly request: InstantiateEncounterEntityInput
  ) {
    super();
  }
}
