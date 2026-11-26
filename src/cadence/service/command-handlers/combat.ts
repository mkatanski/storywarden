import { randomUUID } from 'node:crypto';
import type { CadenceDefinitionsDocument } from '../../types.js';
import type {
  CadenceCommandByKind,
  CadenceCommandDeps,
  CadenceCommandHandlers
} from '../command-dispatch.js';
import {
  assertEncounter,
  assertEncounterCombatant,
  assertInitiativeOrderReferencesRoster,
  assertKnownCounter,
  assertOpenSlot,
  assertRosterContainsCombatant
} from '../guards.js';

type CombatCommandDeps = Pick<CadenceCommandDeps, 'cadenceState' | 'cadenceDefinitions' | 'commit'>;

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
) {
  return cadenceDefinitions.actionSlots
    .filter((slot) => slot.refreshOn.includes(trigger))
    .map((slot) => ({
      scopeType: 'combatant' as const,
      scopeId: combatantId,
      kind: 'action_slot_opened' as const,
      payload: {
        encounterId,
        combatantId,
        slotKey: slot.id
      }
    }));
}

function startCombat(deps: CombatCommandDeps, command: CadenceCommandByKind['start_combat']) {
  assertKnownCounter(deps.cadenceDefinitions, command.counterKey);
  assertRosterContainsCombatant(command.combatants, command.activeCombatantId);
  assertInitiativeOrderReferencesRoster(command.initiativeOrder, command.combatants);
  const encounterId = command.encounterId ?? randomUUID();

  return deps.commit([
    {
      scopeType: 'encounter',
      scopeId: encounterId,
      kind: 'combat_started',
      payload: { encounterId }
    },
    ...command.combatants.map((combatant) => ({
      scopeType: 'encounter' as const,
      scopeId: encounterId,
      kind: 'combatant_added' as const,
      payload: combatant
    })),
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
      deps.cadenceDefinitions,
      encounterId,
      command.activeCombatantId,
      'turn_started'
    ),
    ...getActionSlotOpenRecords(
      deps.cadenceDefinitions,
      encounterId,
      command.activeCombatantId,
      'round_advanced'
    )
  ]);
}

function endCombat(deps: CombatCommandDeps, command: CadenceCommandByKind['end_combat']) {
  assertEncounter(deps.cadenceState, command.encounterId);
  return deps.commit([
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

function addCombatant(deps: CombatCommandDeps, command: CadenceCommandByKind['add_combatant']) {
  assertEncounter(deps.cadenceState, command.encounterId);
  return deps.commit([
    {
      scopeType: 'encounter',
      scopeId: command.encounterId,
      kind: 'combatant_added',
      payload: command
    }
  ]);
}

function removeCombatant(
  deps: CombatCommandDeps,
  command: CadenceCommandByKind['remove_combatant']
) {
  assertEncounter(deps.cadenceState, command.encounterId);
  assertEncounterCombatant(deps.cadenceState, command.encounterId, command.combatantId);
  return deps.commit([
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

function setInitiativeOrder(
  deps: CombatCommandDeps,
  command: CadenceCommandByKind['set_initiative_order']
) {
  assertEncounter(deps.cadenceState, command.encounterId);
  assertInitiativeOrderReferencesRoster(
    command.order,
    deps.cadenceState.listEncounterCombatants(command.encounterId)
  );
  return deps.commit([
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

function advanceRound(deps: CombatCommandDeps, command: CadenceCommandByKind['advance_round']) {
  assertEncounter(deps.cadenceState, command.encounterId);
  assertKnownCounter(deps.cadenceDefinitions, command.counterKey);
  return deps.commit([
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

function startCombatTurn(
  deps: CombatCommandDeps,
  command: CadenceCommandByKind['start_combat_turn']
) {
  assertEncounter(deps.cadenceState, command.encounterId);
  assertEncounterCombatant(deps.cadenceState, command.encounterId, command.combatantId);
  return deps.commit([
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
      deps.cadenceDefinitions,
      command.encounterId,
      command.combatantId,
      'turn_started'
    )
  ]);
}

function endCombatTurn(deps: CombatCommandDeps, command: CadenceCommandByKind['end_combat_turn']) {
  assertEncounter(deps.cadenceState, command.encounterId);
  assertEncounterCombatant(deps.cadenceState, command.encounterId, command.combatantId);
  return deps.commit([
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

function consumeActionSlot(
  deps: CombatCommandDeps,
  command: CadenceCommandByKind['consume_action_slot']
) {
  assertEncounter(deps.cadenceState, command.encounterId);
  assertEncounterCombatant(deps.cadenceState, command.encounterId, command.combatantId);
  assertOpenSlot(deps.cadenceState, command.encounterId, command.combatantId, command.slotKey);
  return deps.commit([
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

export function createCombatCommandHandlers(
  deps: CombatCommandDeps
): Pick<CadenceCommandHandlers, CombatCommandKind> {
  return {
    start_combat: (command) => startCombat(deps, command),
    end_combat: (command) => endCombat(deps, command),
    add_combatant: (command) => addCombatant(deps, command),
    remove_combatant: (command) => removeCombatant(deps, command),
    set_initiative_order: (command) => setInitiativeOrder(deps, command),
    advance_round: (command) => advanceRound(deps, command),
    start_combat_turn: (command) => startCombatTurn(deps, command),
    end_combat_turn: (command) => endCombatTurn(deps, command),
    consume_action_slot: (command) => consumeActionSlot(deps, command)
  };
}
