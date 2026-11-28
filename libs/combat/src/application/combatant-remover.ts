import { CombatantRemoval } from '@storywarden/characters';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { CadenceStateRepository } from '../infrastructure/persistence/sqlite-combat-state.repository';

/**
 * Takes a subject out of an encounter's combat: removes its combatants and their action slots,
 * and clears the active combatant when it was one of them. Characters calls it, through its
 * `CombatantRemoval` port, when an encounter entity is removed.
 */
export class CombatantRemover extends CombatantRemoval {
  constructor(
    private readonly state: Pick<
      CadenceStateRepository,
      | 'getEncounter'
      | 'listEncounterCombatants'
      | 'replaceCombatants'
      | 'replaceCombatantSlots'
      | 'upsertEncounter'
    >
  ) {
    super();
  }

  override removeSubjectCombatants(encounterId: string, subject: RuntimeSubjectRef): string[] {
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
