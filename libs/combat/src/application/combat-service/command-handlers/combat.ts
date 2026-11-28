import { randomUUID } from 'node:crypto';
import type {
  ProgressionPayloadByKind,
  ProgressionRecordDraftByKind
} from '../../../domain/progression-record.types';
import type { CombatDefinitionsDocument, CombatMutationResult } from '../../../domain/combat.types';
import type { CombatCommandByKind, CombatCommandHandlers } from '../command-dispatch';
import type { ProgressionCommitter } from '../commit';
import {
  assertEncounter,
  assertEncounterCombatant,
  assertInitiativeOrderReferencesRoster,
  assertKnownCounter,
  assertNewCombatant,
  assertNewEncounter,
  assertOpenSlot,
  assertRosterContainsCombatant,
  assertUniqueCombatantIds
} from '../guards';
import type { CombatStateReader } from '../types';

type CombatCommandKind =
  | 'start_combat'
  | 'end_combat'
  | 'add_combatant'
  | 'remove_combatant'
  | 'set_initiative_order'
  | 'advance_round'
  | 'start_combat_turn'
  | 'end_combat_turn'
  | 'consume_action_slot';

function getActionSlotOpenRecords(
  combatDefinitions: CombatDefinitionsDocument,
  encounterId: string,
  combatantId: string,
  trigger: 'combat_started' | 'turn_started' | 'round_advanced'
): Array<ProgressionRecordDraftByKind['action_slot_opened']> {
  return combatDefinitions.actionSlots
    .filter((slot) => slot.refreshOn.includes(trigger))
    .map((slot) => ({
      scopeType: 'combatant',
      scopeId: combatantId,
      kind: 'action_slot_opened',
      payload: {
        encounterId,
        combatantId,
        slotKey: slot.id
      }
    }));
}

// Copies only the roster fields, so the payload matches its schema whatever else the command
// carries.
function getCombatantAddedRecord(
  encounterId: string,
  combatant: ProgressionPayloadByKind['combatant_added']
): ProgressionRecordDraftByKind['combatant_added'] {
  return {
    scopeType: 'encounter',
    scopeId: encounterId,
    kind: 'combatant_added',
    payload: {
      combatantId: combatant.combatantId,
      displayName: combatant.displayName,
      subject: combatant.subject,
      ...(combatant.sideKey === undefined ? {} : { sideKey: combatant.sideKey })
    }
  };
}

/** The combat commands: encounters, the roster, initiative, rounds, turns and action slots. */
export class CombatCommands {
  constructor(
    private readonly combatState: CombatStateReader,
    private readonly combatDefinitions: CombatDefinitionsDocument,
    private readonly committer: ProgressionCommitter
  ) {}

  handlers(): Pick<CombatCommandHandlers, CombatCommandKind> {
    return {
      start_combat: (command) => this.startCombat(command),
      end_combat: (command) => this.endCombat(command),
      add_combatant: (command) => this.addCombatant(command),
      remove_combatant: (command) => this.removeCombatant(command),
      set_initiative_order: (command) => this.setInitiativeOrder(command),
      advance_round: (command) => this.advanceRound(command),
      start_combat_turn: (command) => this.startCombatTurn(command),
      end_combat_turn: (command) => this.endCombatTurn(command),
      consume_action_slot: (command) => this.consumeActionSlot(command)
    };
  }

  private startCombat(command: CombatCommandByKind['start_combat']): CombatMutationResult {
    assertKnownCounter(this.combatDefinitions, command.counterKey);
    assertUniqueCombatantIds(command.combatants);
    assertRosterContainsCombatant(command.combatants, command.activeCombatantId);
    assertInitiativeOrderReferencesRoster(command.initiativeOrder, command.combatants);
    const encounterId = command.encounterId ?? randomUUID();
    assertNewEncounter(this.combatState, encounterId);

    return this.committer.commit([
      {
        scopeType: 'encounter',
        scopeId: encounterId,
        kind: 'combat_started',
        payload: { encounterId }
      },
      ...command.combatants.map((combatant) => getCombatantAddedRecord(encounterId, combatant)),
      {
        scopeType: 'encounter',
        scopeId: encounterId,
        kind: 'initiative_order_set',
        payload: {
          order: command.initiativeOrder
        }
      },
      {
        scopeType: 'encounter',
        scopeId: encounterId,
        kind: 'round_advanced',
        payload: {
          counterKey: command.counterKey,
          amount: 1
        }
      },
      {
        scopeType: 'encounter',
        scopeId: encounterId,
        kind: 'turn_started',
        payload: {
          combatantId: command.activeCombatantId,
          turnNumber: 1
        }
      },
      ...getActionSlotOpenRecords(
        this.combatDefinitions,
        encounterId,
        command.activeCombatantId,
        'turn_started'
      ),
      ...getActionSlotOpenRecords(
        this.combatDefinitions,
        encounterId,
        command.activeCombatantId,
        'round_advanced'
      )
    ]);
  }

  private endCombat(command: CombatCommandByKind['end_combat']): CombatMutationResult {
    assertEncounter(this.combatState, command.encounterId);
    return this.committer.commit([
      {
        scopeType: 'encounter',
        scopeId: command.encounterId,
        kind: 'combat_ended',
        payload: {
          encounterId: command.encounterId
        }
      }
    ]);
  }

  private addCombatant(command: CombatCommandByKind['add_combatant']): CombatMutationResult {
    assertEncounter(this.combatState, command.encounterId);
    assertNewCombatant(this.combatState, command.encounterId, command.combatantId);
    return this.committer.commit([getCombatantAddedRecord(command.encounterId, command)]);
  }

  private removeCombatant(command: CombatCommandByKind['remove_combatant']): CombatMutationResult {
    assertEncounter(this.combatState, command.encounterId);
    assertEncounterCombatant(this.combatState, command.encounterId, command.combatantId);
    return this.committer.commit([
      {
        scopeType: 'encounter',
        scopeId: command.encounterId,
        kind: 'combatant_removed',
        payload: {
          combatantId: command.combatantId
        }
      }
    ]);
  }

  private setInitiativeOrder(
    command: CombatCommandByKind['set_initiative_order']
  ): CombatMutationResult {
    assertEncounter(this.combatState, command.encounterId);
    assertInitiativeOrderReferencesRoster(
      command.order,
      this.combatState.listEncounterCombatants(command.encounterId)
    );
    return this.committer.commit([
      {
        scopeType: 'encounter',
        scopeId: command.encounterId,
        kind: 'initiative_order_set',
        payload: {
          order: command.order
        }
      }
    ]);
  }

  private advanceRound(command: CombatCommandByKind['advance_round']): CombatMutationResult {
    assertEncounter(this.combatState, command.encounterId);
    assertKnownCounter(this.combatDefinitions, command.counterKey);
    return this.committer.commit([
      {
        scopeType: 'encounter',
        scopeId: command.encounterId,
        kind: 'round_advanced',
        payload: {
          counterKey: command.counterKey,
          amount: command.amount
        }
      }
    ]);
  }

  private startCombatTurn(command: CombatCommandByKind['start_combat_turn']): CombatMutationResult {
    assertEncounter(this.combatState, command.encounterId);
    assertEncounterCombatant(this.combatState, command.encounterId, command.combatantId);
    return this.committer.commit([
      {
        scopeType: 'encounter',
        scopeId: command.encounterId,
        kind: 'turn_started',
        payload: {
          combatantId: command.combatantId,
          turnNumber: command.turnNumber
        }
      },
      ...getActionSlotOpenRecords(
        this.combatDefinitions,
        command.encounterId,
        command.combatantId,
        'turn_started'
      )
    ]);
  }

  private endCombatTurn(command: CombatCommandByKind['end_combat_turn']): CombatMutationResult {
    assertEncounter(this.combatState, command.encounterId);
    assertEncounterCombatant(this.combatState, command.encounterId, command.combatantId);
    return this.committer.commit([
      {
        scopeType: 'encounter',
        scopeId: command.encounterId,
        kind: 'turn_ended',
        payload: {
          combatantId: command.combatantId,
          turnNumber: command.turnNumber
        }
      }
    ]);
  }

  private consumeActionSlot(
    command: CombatCommandByKind['consume_action_slot']
  ): CombatMutationResult {
    assertEncounter(this.combatState, command.encounterId);
    assertEncounterCombatant(this.combatState, command.encounterId, command.combatantId);
    assertOpenSlot(this.combatState, command.encounterId, command.combatantId, command.slotKey);
    return this.committer.commit([
      {
        scopeType: 'combatant',
        scopeId: command.combatantId,
        kind: 'action_slot_consumed',
        payload: {
          encounterId: command.encounterId,
          combatantId: command.combatantId,
          slotKey: command.slotKey
        }
      }
    ]);
  }
}
