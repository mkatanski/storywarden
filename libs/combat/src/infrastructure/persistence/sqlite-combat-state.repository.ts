import type { GameDb } from '@storywarden/core/database';
import {
  CombatantSlotStateTable,
  type CombatantSlotState
} from './sqlite-combat-state-repository/combatant-slot-state';
import {
  CombatantStateTable,
  type EncounterCombatantState
} from './sqlite-combat-state-repository/combatant-state';
import {
  CounterStateTable,
  type CounterKey,
  type CounterState
} from './sqlite-combat-state-repository/counter-state';
import {
  ElapsedStateTable,
  type ElapsedIncrement,
  type ElapsedKey,
  type ElapsedState
} from './sqlite-combat-state-repository/elapsed-state';
import {
  EncounterStateTable,
  type EncounterState
} from './sqlite-combat-state-repository/encounter-state';
import { RestStateTable, type RestState } from './sqlite-combat-state-repository/rest-state';
import {
  SessionStateTable,
  type SessionCadenceState
} from './sqlite-combat-state-repository/session-state';
import { TravelStateTable, type TravelState } from './sqlite-combat-state-repository/travel-state';

export type { CombatantSlotState } from './sqlite-combat-state-repository/combatant-slot-state';
export type { EncounterCombatantState } from './sqlite-combat-state-repository/combatant-state';
export type { CounterKey, CounterState } from './sqlite-combat-state-repository/counter-state';
export type {
  ElapsedIncrement,
  ElapsedKey,
  ElapsedState
} from './sqlite-combat-state-repository/elapsed-state';
export type { EncounterState } from './sqlite-combat-state-repository/encounter-state';
export type { RestState } from './sqlite-combat-state-repository/rest-state';
export type { SessionCadenceState } from './sqlite-combat-state-repository/session-state';
export type { TravelState } from './sqlite-combat-state-repository/travel-state';

/**
 * The projected cadence state of every session: the session pointers, elapsed time, counters,
 * encounters with their combatants and action slots, travel and rest. The projector writes it
 * from progression records; the cadence service reads it to check commands.
 */
export interface CadenceStateRepository {
  upsertSession(input: SessionCadenceState): void;
  getSession(sessionId: string): SessionCadenceState | null;
  /** Adds to the scope's elapsed total for the unit, starting from zero. */
  addElapsed(input: ElapsedIncrement): void;
  getElapsed(input: ElapsedKey): ElapsedState | null;
  /** The elapsed totals of the session and of its encounters, combatants and characters. */
  listElapsedBySession(sessionId: string): ElapsedState[];
  setCounter(input: CounterState): void;
  getCounter(input: CounterKey): CounterState | null;
  /** The counters of the session and of its encounters, combatants and characters. */
  listCountersBySession(sessionId: string): CounterState[];
  upsertEncounter(input: EncounterState): void;
  getEncounter(encounterId: string): EncounterState | null;
  /**
   * Makes `combatants` the encounter's whole roster. The combatants that leave are deleted with
   * their action slots; the ones that stay keep their slots. Throws, and writes nothing, when
   * `combatants` names a combatant id twice.
   */
  replaceCombatants(
    encounterId: string,
    combatants: Array<Omit<EncounterCombatantState, 'encounterId'>>
  ): void;
  /** In initiative order, then by display name. */
  listEncounterCombatants(encounterId: string): EncounterCombatantState[];
  /** Replaces every action slot of the combatant. */
  replaceCombatantSlots(
    encounterId: string,
    combatantId: string,
    slots: CombatantSlotState[]
  ): void;
  listCombatantSlots(encounterId: string, combatantId: string): CombatantSlotState[];
  upsertTravelState(input: TravelState): void;
  /** The session's active travel, if it is still active. */
  getActiveTravelState(sessionId: string): TravelState | null;
  upsertRestState(input: RestState): void;
  /** The session's active rest, if it is still in progress. */
  getActiveRestState(sessionId: string): RestState | null;
}

export class SqliteCadenceStateRepository implements CadenceStateRepository {
  private readonly sessions: SessionStateTable;
  private readonly elapsed: ElapsedStateTable;
  private readonly counters: CounterStateTable;
  private readonly encounters: EncounterStateTable;
  private readonly combatants: CombatantStateTable;
  private readonly combatantSlots: CombatantSlotStateTable;
  private readonly travel: TravelStateTable;
  private readonly rests: RestStateTable;

  constructor(db: GameDb) {
    this.sessions = new SessionStateTable(db);
    this.elapsed = new ElapsedStateTable(db);
    this.counters = new CounterStateTable(db);
    this.encounters = new EncounterStateTable(db);
    this.combatants = new CombatantStateTable(db);
    this.combatantSlots = new CombatantSlotStateTable(db);
    this.travel = new TravelStateTable(db);
    this.rests = new RestStateTable(db);
  }

  upsertSession(input: SessionCadenceState): void {
    this.sessions.upsert(input);
  }

  getSession(sessionId: string): SessionCadenceState | null {
    return this.sessions.get(sessionId);
  }

  addElapsed(input: ElapsedIncrement): void {
    this.elapsed.add(input);
  }

  getElapsed(input: ElapsedKey): ElapsedState | null {
    return this.elapsed.get(input);
  }

  listElapsedBySession(sessionId: string): ElapsedState[] {
    return this.elapsed.listBySession(sessionId);
  }

  setCounter(input: CounterState): void {
    this.counters.set(input);
  }

  getCounter(input: CounterKey): CounterState | null {
    return this.counters.get(input);
  }

  listCountersBySession(sessionId: string): CounterState[] {
    return this.counters.listBySession(sessionId);
  }

  upsertEncounter(input: EncounterState): void {
    this.encounters.upsert(input);
  }

  getEncounter(encounterId: string): EncounterState | null {
    return this.encounters.get(encounterId);
  }

  replaceCombatants(
    encounterId: string,
    combatants: Array<Omit<EncounterCombatantState, 'encounterId'>>
  ): void {
    this.combatants.replace(encounterId, combatants);
  }

  listEncounterCombatants(encounterId: string): EncounterCombatantState[] {
    return this.combatants.list(encounterId);
  }

  replaceCombatantSlots(
    encounterId: string,
    combatantId: string,
    slots: CombatantSlotState[]
  ): void {
    this.combatantSlots.replace(encounterId, combatantId, slots);
  }

  listCombatantSlots(encounterId: string, combatantId: string): CombatantSlotState[] {
    return this.combatantSlots.list(encounterId, combatantId);
  }

  upsertTravelState(input: TravelState): void {
    this.travel.upsert(input);
  }

  getActiveTravelState(sessionId: string): TravelState | null {
    return this.travel.getActive(sessionId);
  }

  upsertRestState(input: RestState): void {
    this.rests.upsert(input);
  }

  getActiveRestState(sessionId: string): RestState | null {
    return this.rests.getActive(sessionId);
  }
}
