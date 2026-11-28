import {
  getRestKindDefinition,
  hasCadenceCounter,
  hasTravelPace
} from '../../domain/combat-definitions';
import type { CadenceDefinitionsDocument } from '../../domain/combat.types';
import type { CadenceStateReader } from './types';

export function assertEncounter(cadenceState: CadenceStateReader, encounterId: string) {
  const encounter = cadenceState.getEncounter(encounterId);

  if (!encounter || encounter.status !== 'active') {
    throw new Error(`Active encounter not found: ${encounterId}`);
  }

  return encounter;
}

export function assertEncounterCombatant(
  cadenceState: CadenceStateReader,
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

/** An encounter id names one encounter for good: an active or ended encounter never restarts. */
export function assertNewEncounter(cadenceState: CadenceStateReader, encounterId: string) {
  if (cadenceState.getEncounter(encounterId)) {
    throw new Error(`Encounter already exists: ${encounterId}`);
  }
}

/** A `start_combat` roster names each combatant id once. */
export function assertUniqueCombatantIds(combatants: Array<{ combatantId: string }>) {
  const seen = new Set<string>();

  for (const { combatantId } of combatants) {
    if (seen.has(combatantId)) {
      throw new Error(`Duplicate combatant id in the start_combat roster: ${combatantId}`);
    }

    seen.add(combatantId);
  }
}

/**
 * A combatant id names one combatant of an encounter: a new combatant cannot take the id of one in
 * the roster, whether that one is active, defeated or removed.
 */
export function assertNewCombatant(
  cadenceState: CadenceStateReader,
  encounterId: string,
  combatantId: string
) {
  const roster = cadenceState.listEncounterCombatants(encounterId);

  if (roster.some((combatant) => combatant.combatantId === combatantId)) {
    throw new Error(`Encounter ${encounterId} already has a combatant with id ${combatantId}`);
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
  cadenceState: CadenceStateReader,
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
  cadenceState: CadenceStateReader,
  sessionId: string,
  restStateId: string
) {
  const activeRest = cadenceState.getActiveRestState(sessionId);

  if (!activeRest || activeRest.restStateId !== restStateId) {
    throw new Error(`Active rest not found: ${restStateId}`);
  }

  return activeRest;
}
