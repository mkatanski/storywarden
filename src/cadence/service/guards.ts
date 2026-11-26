import { getRestKindDefinition, hasCadenceCounter, hasTravelPace } from '../definitions.js';
import type { CadenceDefinitionsDocument } from '../types.js';
import type { CadenceStateRepository } from './types.js';

export function assertEncounter(cadenceState: CadenceStateRepository, encounterId: string) {
  const encounter = cadenceState.getEncounter(encounterId);

  if (!encounter || encounter.status !== 'active') {
    throw new Error(`Active encounter not found: ${encounterId}`);
  }

  return encounter;
}

export function assertEncounterCombatant(
  cadenceState: CadenceStateRepository,
  encounterId: string,
  combatantId: string
) {
  const combatant = cadenceState
    .listEncounterCombatants(encounterId)
    .find((entry) => entry.combatantId === combatantId);

  if (!combatant || combatant.participationStatus !== 'active') {
    throw new Error(`Encounter combatant not found: ${combatantId}`);
  }

  return combatant;
}

export function assertRosterContainsCombatant(
  combatants: Array<{ combatantId: string }>,
  combatantId: string
) {
  if (!combatants.some((combatant) => combatant.combatantId === combatantId)) {
    throw new Error(`Encounter combatant not found: ${combatantId}`);
  }
}

export function assertInitiativeOrderReferencesRoster(
  order: Array<{ combatantId: string }>,
  combatants: Array<{ combatantId: string }>
) {
  for (const entry of order) {
    assertRosterContainsCombatant(combatants, entry.combatantId);
  }
}

export function assertKnownCounter(
  cadenceDefinitions: CadenceDefinitionsDocument,
  counterKey: string
) {
  if (!hasCadenceCounter(cadenceDefinitions, counterKey)) {
    throw new Error(`Unknown cadence counter: ${counterKey}`);
  }
}

export function assertKnownTravelPace(
  cadenceDefinitions: CadenceDefinitionsDocument,
  paceId: string
) {
  if (!hasTravelPace(cadenceDefinitions, paceId)) {
    throw new Error(`Unknown travel pace: ${paceId}`);
  }
}

export function getKnownRestKind(
  cadenceDefinitions: CadenceDefinitionsDocument,
  restKindId: string
) {
  const restKind = getRestKindDefinition(cadenceDefinitions, restKindId);

  if (!restKind) {
    throw new Error(`Unknown rest kind: ${restKindId}`);
  }

  return restKind;
}

export function assertOpenSlot(
  cadenceState: CadenceStateRepository,
  encounterId: string,
  combatantId: string,
  slotKey: string
) {
  const slot = cadenceState
    .listCombatantSlots(encounterId, combatantId)
    .find((entry) => entry.slotKey === slotKey);

  if (!slot || slot.state !== 'open') {
    throw new Error(`Slot is not open: ${slotKey}`);
  }
}

export function getActiveRestState(
  cadenceState: CadenceStateRepository,
  sessionId: string,
  restStateId: string
) {
  const activeRest = cadenceState.getActiveRestState(sessionId);

  if (!activeRest || activeRest.restStateId !== restStateId) {
    throw new Error(`Active rest not found: ${restStateId}`);
  }

  return activeRest;
}
