import type { CombatSession, SessionRest, SessionTravel } from '../../domain/combat-session';
import type { Combatant } from '../../domain/combatant';
import type { Encounter } from '../../domain/encounter';
import type {
  CombatantSlotState,
  CounterState,
  EncounterCombatantState,
  EncounterState,
  RestState,
  SessionCombatState,
  TravelState
} from '../../domain/read-models/combat-state.types';

// The rows of the projected combat state that a combat session holds, one function per table.

export function sessionRow(session: CombatSession, lastSequence: number): SessionCombatState {
  return {
    sessionId: session.id,
    activeEncounterId: session.activeEncounterId,
    activeTravelStateId: session.activeTravelStateId,
    activeRestStateId: session.activeRestStateId,
    lastProgressionSequence: lastSequence
  };
}

export function encounterRow(session: CombatSession, encounter: Encounter): EncounterState {
  return {
    encounterId: encounter.id,
    sessionId: session.id,
    status: encounter.status,
    activeCombatantId: encounter.activeCombatantId,
    activeTurnNumber: encounter.activeTurnNumber,
    initiativeOrderVersion: encounter.initiativeOrderVersion
  };
}

export function combatantRow(combatant: Combatant): Omit<EncounterCombatantState, 'encounterId'> {
  return {
    combatantId: combatant.id,
    subject: combatant.subject,
    displayName: combatant.displayName,
    sideKey: combatant.sideKey,
    participationStatus: combatant.participationStatus,
    initiativeRank: combatant.initiativeRank,
    initiativeScore: combatant.initiativeScore,
    tieBreaker: combatant.tieBreaker
  };
}

export function slotRows(combatant: Combatant): CombatantSlotState[] {
  return [...combatant.actionSlots].map(([slotKey, state]) => ({ slotKey, state }));
}

export function counterRow(encounter: Encounter, counterKey: string, value: number): CounterState {
  return { scopeType: 'encounter', scopeId: encounter.id, counterKey, value };
}

export function travelRow(session: CombatSession, travel: SessionTravel): TravelState {
  return {
    travelStateId: travel.id,
    sessionId: session.id,
    paceId: travel.paceId,
    status: travel.status,
    metadataJson: JSON.stringify(travel.lastChange)
  };
}

export function restRow(session: CombatSession, rest: SessionRest): RestState {
  return {
    restStateId: rest.id,
    sessionId: session.id,
    restKindId: rest.restKindId,
    status: rest.status,
    metadataJson: JSON.stringify(rest.lastChange)
  };
}
