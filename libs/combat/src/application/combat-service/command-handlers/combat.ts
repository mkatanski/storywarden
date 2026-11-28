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
import type { CombatCall, CombatStateReader } from '../types';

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
  definitions: CombatDefinitionsDocument,
  encounterId: string,
  combatantId: string,
  trigger: 'combat_started' | 'turn_started' | 'round_advanced'
): Array<ProgressionRecordDraftByKind['action_slot_opened']> {
  return definitions.actionSlots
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
    private readonly committer: ProgressionCommitter
  ) {}

  handlers(): Pick<CombatCommandHandlers, CombatCommandKind> {
    return {
      start_combat: (call, command) => this.startCombat(call, command),
      end_combat: (call, command) => this.endCombat(call, command),
      add_combatant: (call, command) => this.addCombatant(call, command),
      remove_combatant: (call, command) => this.removeCombatant(call, command),
      set_initiative_order: (call, command) => this.setInitiativeOrder(call, command),
      advance_round: (call, command) => this.advanceRound(call, command),
      start_combat_turn: (call, command) => this.startCombatTurn(call, command),
      end_combat_turn: (call, command) => this.endCombatTurn(call, command),
      consume_action_slot: (call, command) => this.consumeActionSlot(call, command)
    };
  }

  private startCombat(
    call: CombatCall,
    command: CombatCommandByKind['start_combat']
  ): CombatMutationResult {
    assertKnownCounter(call.definitions, command.counterKey);
    assertUniqueCombatantIds(command.combatants);
    assertRosterContainsCombatant(command.combatants, command.activeCombatantId);
    assertInitiativeOrderReferencesRoster(command.initiativeOrder, command.combatants);
    const encounterId = command.encounterId ?? randomUUID();
    assertNewEncounter(this.combatState, encounterId);

    return this.committer.commit(call, [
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
        call.definitions,
        encounterId,
        command.activeCombatantId,
        'turn_started'
      ),
      ...getActionSlotOpenRecords(
        call.definitions,
        encounterId,
        command.activeCombatantId,
        'round_advanced'
      )
    ]);
  }

  private endCombat(
    call: CombatCall,
    command: CombatCommandByKind['end_combat']
  ): CombatMutationResult {
    assertEncounter(this.combatState, command.encounterId);
    return this.committer.commit(call, [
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

  private addCombatant(
    call: CombatCall,
    command: CombatCommandByKind['add_combatant']
  ): CombatMutationResult {
    assertEncounter(this.combatState, command.encounterId);
    assertNewCombatant(this.combatState, command.encounterId, command.combatantId);
    return this.committer.commit(call, [getCombatantAddedRecord(command.encounterId, command)]);
  }

  private removeCombatant(
    call: CombatCall,
    command: CombatCommandByKind['remove_combatant']
  ): CombatMutationResult {
    assertEncounter(this.combatState, command.encounterId);
    assertEncounterCombatant(this.combatState, command.encounterId, command.combatantId);
    return this.committer.commit(call, [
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
    call: CombatCall,
    command: CombatCommandByKind['set_initiative_order']
  ): CombatMutationResult {
    assertEncounter(this.combatState, command.encounterId);
    assertInitiativeOrderReferencesRoster(
      command.order,
      this.combatState.listEncounterCombatants(command.encounterId)
    );
    return this.committer.commit(call, [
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

  private advanceRound(
    call: CombatCall,
    command: CombatCommandByKind['advance_round']
  ): CombatMutationResult {
    assertEncounter(this.combatState, command.encounterId);
    assertKnownCounter(call.definitions, command.counterKey);
    return this.committer.commit(call, [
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
    call: CombatCall,
    command: CombatCommandByKind['start_combat_turn']
  ): CombatMutationResult {
    assertEncounter(this.combatState, command.encounterId);
    assertEncounterCombatant(this.combatState, command.encounterId, command.combatantId);
    return this.committer.commit(call, [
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
        call.definitions,
        command.encounterId,
        command.combatantId,
        'turn_started'
      )
    ]);
  }

  private endCombatTurn(
    call: CombatCall,
    command: CombatCommandByKind['end_combat_turn']
  ): CombatMutationResult {
    assertEncounter(this.combatState, command.encounterId);
    assertEncounterCombatant(this.combatState, command.encounterId, command.combatantId);
    return this.committer.commit(call, [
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
    call: CombatCall,
    command: CombatCommandByKind['consume_action_slot']
  ): CombatMutationResult {
    assertEncounter(this.combatState, command.encounterId);
    assertEncounterCombatant(this.combatState, command.encounterId, command.combatantId);
    assertOpenSlot(this.combatState, command.encounterId, command.combatantId, command.slotKey);
    return this.committer.commit(call, [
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
