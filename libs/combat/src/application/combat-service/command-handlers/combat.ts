import { randomUUID } from 'node:crypto';
import type {
  ProgressionPayloadByKind,
  ProgressionRecordDraftByKind
} from '../../../domain/progression-record.types';
import type {
  CadenceDefinitionsDocument,
  CadenceMutationResult
} from '../../../domain/combat.types';
import type { CadenceCommandByKind, CadenceCommandHandlers } from '../command-dispatch';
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
import type { CadenceStateReader } from '../types';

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
  cadenceDefinitions: CadenceDefinitionsDocument,
  encounterId: string,
  combatantId: string,
  trigger: 'combat_started' | 'turn_started' | 'round_advanced'
): Array<ProgressionRecordDraftByKind['action_slot_opened']> {
  return cadenceDefinitions.actionSlots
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
    private readonly cadenceState: CadenceStateReader,
    private readonly cadenceDefinitions: CadenceDefinitionsDocument,
    private readonly committer: ProgressionCommitter
  ) {}

  handlers(): Pick<CadenceCommandHandlers, CombatCommandKind> {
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

  private startCombat(command: CadenceCommandByKind['start_combat']): CadenceMutationResult {
    assertKnownCounter(this.cadenceDefinitions, command.counterKey);
    assertUniqueCombatantIds(command.combatants);
    assertRosterContainsCombatant(command.combatants, command.activeCombatantId);
    assertInitiativeOrderReferencesRoster(command.initiativeOrder, command.combatants);
    const encounterId = command.encounterId ?? randomUUID();
    assertNewEncounter(this.cadenceState, encounterId);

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
        this.cadenceDefinitions,
        encounterId,
        command.activeCombatantId,
        'turn_started'
      ),
      ...getActionSlotOpenRecords(
        this.cadenceDefinitions,
        encounterId,
        command.activeCombatantId,
        'round_advanced'
      )
    ]);
  }

  private endCombat(command: CadenceCommandByKind['end_combat']): CadenceMutationResult {
    assertEncounter(this.cadenceState, command.encounterId);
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

  private addCombatant(command: CadenceCommandByKind['add_combatant']): CadenceMutationResult {
    assertEncounter(this.cadenceState, command.encounterId);
    assertNewCombatant(this.cadenceState, command.encounterId, command.combatantId);
    return this.committer.commit([getCombatantAddedRecord(command.encounterId, command)]);
  }

  private removeCombatant(
    command: CadenceCommandByKind['remove_combatant']
  ): CadenceMutationResult {
    assertEncounter(this.cadenceState, command.encounterId);
    assertEncounterCombatant(this.cadenceState, command.encounterId, command.combatantId);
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
    command: CadenceCommandByKind['set_initiative_order']
  ): CadenceMutationResult {
    assertEncounter(this.cadenceState, command.encounterId);
    assertInitiativeOrderReferencesRoster(
      command.order,
      this.cadenceState.listEncounterCombatants(command.encounterId)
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

  private advanceRound(command: CadenceCommandByKind['advance_round']): CadenceMutationResult {
    assertEncounter(this.cadenceState, command.encounterId);
    assertKnownCounter(this.cadenceDefinitions, command.counterKey);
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

  private startCombatTurn(
    command: CadenceCommandByKind['start_combat_turn']
  ): CadenceMutationResult {
    assertEncounter(this.cadenceState, command.encounterId);
    assertEncounterCombatant(this.cadenceState, command.encounterId, command.combatantId);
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
        this.cadenceDefinitions,
        command.encounterId,
        command.combatantId,
        'turn_started'
      )
    ]);
  }

  private endCombatTurn(command: CadenceCommandByKind['end_combat_turn']): CadenceMutationResult {
    assertEncounter(this.cadenceState, command.encounterId);
    assertEncounterCombatant(this.cadenceState, command.encounterId, command.combatantId);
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
    command: CadenceCommandByKind['consume_action_slot']
  ): CadenceMutationResult {
    assertEncounter(this.cadenceState, command.encounterId);
    assertEncounterCombatant(this.cadenceState, command.encounterId, command.combatantId);
    assertOpenSlot(this.cadenceState, command.encounterId, command.combatantId, command.slotKey);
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
