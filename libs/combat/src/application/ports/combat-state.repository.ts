import type {
  CombatantSlotState,
  CounterKey,
  CounterState,
  ElapsedIncrement,
  ElapsedKey,
  ElapsedState,
  EncounterCombatantState,
  EncounterState,
  RestState,
  SessionCombatState,
  TravelState
} from '../../domain/read-models/combat-state.types';

/**
 * The projected combat state of every session, the read model of combat: the session pointers,
 * elapsed time, counters, encounters with their combatants and action slots, travel and rest.
 * Saving a session's combat writes it from the new events in the same transaction, so a command
 * reads its own writes; the combat snapshot is read from it. Characters' removal of an encounter
 * entity takes the entity's combatants out of it directly (`CombatantRemover`).
 */
export abstract class CombatStateRepository {
  abstract upsertSession(input: SessionCombatState): void;
  abstract getSession(sessionId: string): SessionCombatState | null;
  /** Adds to the scope's elapsed total for the unit, starting from zero. */
  abstract addElapsed(input: ElapsedIncrement): void;
  abstract getElapsed(input: ElapsedKey): ElapsedState | null;
  /** The elapsed totals of the session and of its encounters, combatants and characters. */
  abstract listElapsedBySession(sessionId: string): ElapsedState[];
  abstract setCounter(input: CounterState): void;
  abstract getCounter(input: CounterKey): CounterState | null;
  /** The counters of the session and of its encounters, combatants and characters. */
  abstract listCountersBySession(sessionId: string): CounterState[];
  /**
   * Writes an encounter of `input.sessionId`; an encounter of another session with its id stays as
   * it is.
   */
  abstract upsertEncounter(input: EncounterState): void;
  abstract getEncounter(encounterId: string): EncounterState | null;
  /** Writes the combatant's row in the encounter's roster, keeping its action slots. */
  abstract upsertCombatant(
    encounterId: string,
    combatant: Omit<EncounterCombatantState, 'encounterId'>
  ): void;
  /**
   * Makes `combatants` the encounter's whole roster. The combatants that leave are deleted with
   * their action slots; the ones that stay keep their slots. Throws, and writes nothing, when
   * `combatants` names a combatant id twice.
   */
  abstract replaceCombatants(
    encounterId: string,
    combatants: Array<Omit<EncounterCombatantState, 'encounterId'>>
  ): void;
  /** In initiative order, then by display name. */
  abstract listEncounterCombatants(encounterId: string): EncounterCombatantState[];
  /** Replaces every action slot of the combatant. */
  abstract replaceCombatantSlots(
    encounterId: string,
    combatantId: string,
    slots: CombatantSlotState[]
  ): void;
  abstract listCombatantSlots(encounterId: string, combatantId: string): CombatantSlotState[];
  /** Writes a travel of `input.sessionId`; a travel of another session with its id stays as it is. */
  abstract upsertTravelState(input: TravelState): void;
  /** The travel with this id, of whichever session. */
  abstract getTravelState(travelStateId: string): TravelState | null;
  /** The session's active travel, if it is still active. */
  abstract getActiveTravelState(sessionId: string): TravelState | null;
  /** Writes a rest of `input.sessionId`; a rest of another session with its id stays as it is. */
  abstract upsertRestState(input: RestState): void;
  /** The rest with this id, of whichever session. */
  abstract getRestState(restStateId: string): RestState | null;
  /** The session's active rest, if it is still in progress. */
  abstract getActiveRestState(sessionId: string): RestState | null;
}
