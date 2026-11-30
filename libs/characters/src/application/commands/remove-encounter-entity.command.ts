import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';

export type RemoveEncounterEntityInput = { entityId: string; reasonCode: string };

/**
 * The removed entity, and the combatants it took out of the encounters of its session, encounter
 * by encounter; an id appears once for each encounter it left.
 */
export type EncounterEntityRemoval = { entityId: string; removedCombatantIds: string[] };

/**
 * Remove an encounter entity with its combatants and its runtime state, and log it in the
 * session's event log.
 */
export class RemoveEncounterEntityCommand extends Command<EncounterEntityRemoval> {
  constructor(
    readonly session: SessionContext,
    readonly request: RemoveEncounterEntityInput
  ) {
    super();
  }
}
