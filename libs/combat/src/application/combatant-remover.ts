import type { CombatantRemoval, RuntimeSubjectRef } from '#domains/actors/index.js';
import type { CadenceStateRepository } from './cadence-state-repository.js';

/**
 * Takes a subject out of an encounter's combat: removes its combatants and their action slots,
 * and clears the active combatant when it was one of them. Actors calls it, through its
 * `CombatantRemoval` port, when an encounter entity is removed.
 */
export class CombatantRemover implements CombatantRemoval {
  constructor(
    private readonly state: Pick<
      CadenceStateRepository,
      | 'getEncounter'
      | 'listEncounterCombatants'
      | 'replaceCombatants'
      | 'replaceCombatantSlots'
      | 'upsertEncounter'
    >
  ) {}

  removeSubjectCombatants(encounterId: string, subject: RuntimeSubjectRef): string[] {
    const encounter = this.state.getEncounter(encounterId);

    if (!encounter) {
      return [];
    }

    const combatants = this.state.listEncounterCombatants(encounterId);
    const removedCombatantIds = combatants
      .filter(
        (combatant) =>
          combatant.subject.kind === subject.kind && combatant.subject.id === subject.id
      )
      .map((combatant) => combatant.combatantId);

    if (removedCombatantIds.length === 0) {
      return [];
    }

    this.state.replaceCombatants(
      encounterId,
      combatants.filter((combatant) => !removedCombatantIds.includes(combatant.combatantId))
    );

    for (const combatantId of removedCombatantIds) {
      this.state.replaceCombatantSlots(encounterId, combatantId, []);
    }

    if (encounter.activeCombatantId && removedCombatantIds.includes(encounter.activeCombatantId)) {
      this.state.upsertEncounter({
        ...encounter,
        activeCombatantId: null
      });
    }

    return removedCombatantIds;
  }
}
