/**
 * The entity `entityId`, instantiated into encounter `encounterId`, was removed for `reasonCode`,
 * and with it its runtime state and its combatants `removedCombatantIds`, from every encounter of
 * its session.
 */
export class EncounterEntityRemovedEvent {
  constructor(
    readonly entityId: string,
    readonly encounterId: string,
    readonly reasonCode: string,
    readonly removedCombatantIds: string[]
  ) {}
}
