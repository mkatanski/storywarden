import { Injectable } from '@nestjs/common';
import { DrizzleDatabase } from '@storywarden/core/database';
import { CombatStateRepository } from '../../application/ports/combat-state.repository';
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
import { CombatantSlotStateTable } from './drizzle-combat-state-repository/combatant-slot-state';
import { CombatantStateTable } from './drizzle-combat-state-repository/combatant-state';
import { CounterStateTable } from './drizzle-combat-state-repository/counter-state';
import { ElapsedStateTable } from './drizzle-combat-state-repository/elapsed-state';
import { EncounterStateTable } from './drizzle-combat-state-repository/encounter-state';
import { RestStateTable } from './drizzle-combat-state-repository/rest-state';
import { SessionStateTable } from './drizzle-combat-state-repository/session-state';
import { TravelStateTable } from './drizzle-combat-state-repository/travel-state';

/**
 * The projected combat state, on the Drizzle client `DatabaseModule` provides: one table class per
 * table.
 */
@Injectable()
export class DrizzleCombatStateRepository extends CombatStateRepository {
  private readonly sessions: SessionStateTable;
  private readonly elapsed: ElapsedStateTable;
  private readonly counters: CounterStateTable;
  private readonly encounters: EncounterStateTable;
  private readonly combatants: CombatantStateTable;
  private readonly combatantSlots: CombatantSlotStateTable;
  private readonly travel: TravelStateTable;
  private readonly rests: RestStateTable;

  constructor(database: DrizzleDatabase) {
    super();
    const db = database.db;
    this.sessions = new SessionStateTable(db);
    this.elapsed = new ElapsedStateTable(db);
    this.counters = new CounterStateTable(db);
    this.encounters = new EncounterStateTable(db);
    this.combatants = new CombatantStateTable(db);
    this.combatantSlots = new CombatantSlotStateTable(db);
    this.travel = new TravelStateTable(db);
    this.rests = new RestStateTable(db);
  }

  override upsertSession(input: SessionCombatState): void {
    this.sessions.upsert(input);
  }

  override getSession(sessionId: string): SessionCombatState | null {
    return this.sessions.get(sessionId);
  }

  override addElapsed(input: ElapsedIncrement): void {
    this.elapsed.add(input);
  }

  override getElapsed(input: ElapsedKey): ElapsedState | null {
    return this.elapsed.get(input);
  }

  override listElapsedBySession(sessionId: string): ElapsedState[] {
    return this.elapsed.listBySession(sessionId);
  }

  override setCounter(input: CounterState): void {
    this.counters.set(input);
  }

  override getCounter(input: CounterKey): CounterState | null {
    return this.counters.get(input);
  }

  override listCountersBySession(sessionId: string): CounterState[] {
    return this.counters.listBySession(sessionId);
  }

  override upsertEncounter(input: EncounterState): void {
    this.encounters.upsert(input);
  }

  override getEncounter(encounterId: string): EncounterState | null {
    return this.encounters.get(encounterId);
  }

  override upsertCombatant(
    encounterId: string,
    combatant: Omit<EncounterCombatantState, 'encounterId'>
  ): void {
    this.combatants.upsert(encounterId, combatant);
  }

  override replaceCombatants(
    encounterId: string,
    combatants: Array<Omit<EncounterCombatantState, 'encounterId'>>
  ): void {
    this.combatants.replace(encounterId, combatants);
  }

  override listEncounterCombatants(encounterId: string): EncounterCombatantState[] {
    return this.combatants.list(encounterId);
  }

  override replaceCombatantSlots(
    encounterId: string,
    combatantId: string,
    slots: CombatantSlotState[]
  ): void {
    this.combatantSlots.replace(encounterId, combatantId, slots);
  }

  override listCombatantSlots(encounterId: string, combatantId: string): CombatantSlotState[] {
    return this.combatantSlots.list(encounterId, combatantId);
  }

  override upsertTravelState(input: TravelState): void {
    this.travel.upsert(input);
  }

  override getTravelState(travelStateId: string): TravelState | null {
    return this.travel.get(travelStateId);
  }

  override getActiveTravelState(sessionId: string): TravelState | null {
    return this.travel.getActive(sessionId);
  }

  override upsertRestState(input: RestState): void {
    this.rests.upsert(input);
  }

  override getRestState(restStateId: string): RestState | null {
    return this.rests.get(restStateId);
  }

  override getActiveRestState(sessionId: string): RestState | null {
    return this.rests.getActive(sessionId);
  }
}
