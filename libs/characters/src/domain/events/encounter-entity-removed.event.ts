/**
 * The entity `entityId` left encounter `encounterId` for `reasonCode`, and with it its combatants
 * `removedCombatantIds` and its runtime state.
 */
export class EncounterEntityRemovedEvent {
  constructor(
    readonly entityId: string,
    readonly encounterId: string,
    readonly reasonCode: string,
    readonly removedCombatantIds: string[]
  ) {}
}
