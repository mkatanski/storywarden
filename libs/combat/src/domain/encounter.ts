import { Entity, type RuntimeSubjectRef } from '@storywarden/shared/domain';
import { Combatant } from './combatant';
import { DuplicateCombatantError } from './duplicate-combatant.error';
import { EncounterCombatantNotFoundError } from './encounter-combatant-not-found.error';
import type { CombatantProfile, InitiativeOrderEntry } from './progression-record.types';

export type EncounterStatus = 'active' | 'ended';

/**
 * One encounter of a session: whether it is still active, its active combatant and turn, its
 * roster, the version of its initiative order and its counters. It belongs to its session, whose
 * event handlers are the only callers of its changing methods.
 */
export class Encounter extends Entity {
  private currentStatus: EncounterStatus = 'active';
  private activeCombatant: string | null = null;
  private activeTurn = 0;
  private orderVersion: number | null = null;
  private readonly roster = new Map<string, Combatant>();
  private readonly counterValues = new Map<string, number>();

  get status(): EncounterStatus {
    return this.currentStatus;
  }

  get isActive(): boolean {
    return this.currentStatus === 'active';
  }

  get activeCombatantId(): string | null {
    return this.activeCombatant;
  }

  get activeTurnNumber(): number {
    return this.activeTurn;
  }

  /** How many initiative orders the encounter had; null before its first. */
  get initiativeOrderVersion(): number | null {
    return this.orderVersion;
  }

  /** The whole roster, removed and defeated combatants included, in the order they joined. */
  get combatants(): readonly Combatant[] {
    return [...this.roster.values()];
  }

  get counters(): ReadonlyMap<string, number> {
    return this.counterValues;
  }

  combatant(combatantId: string): Combatant | undefined {
    return this.roster.get(combatantId);
  }

  /** The combatants that stand for the subject, removed and defeated ones included. */
  combatantsOf(subject: RuntimeSubjectRef): Combatant[] {
    return this.combatants.filter(
      (combatant) => combatant.subject.kind === subject.kind && combatant.subject.id === subject.id
    );
  }

  /** The combatant `combatantId`, when it is in the roster and still takes part. */
  requireActiveCombatant(combatantId: string): Combatant {
    const combatant = this.roster.get(combatantId);

    if (!combatant?.isActive) {
      throw new EncounterCombatantNotFoundError(combatantId);
    }

    return combatant;
  }

  /** A new combatant takes an id no combatant of the roster has, whatever its status. */
  requireNewCombatant(combatantId: string): void {
    if (this.roster.has(combatantId)) {
      throw DuplicateCombatantError.inEncounter(this.id, combatantId);
    }
  }

  /** Every entry of an initiative order names a combatant of the roster, whatever its status. */
  requireRanksRoster(order: readonly InitiativeOrderEntry[]): void {
    for (const { combatantId } of order) {
      if (!this.roster.has(combatantId)) {
        throw new EncounterCombatantNotFoundError(combatantId);
      }
    }
  }

  /**
   * Starts over as an active encounter without an active combatant, turn or initiative order. Its
   * roster and counters stay: a database written before encounter ids became unique can hold a
   * second `combat_started` record for one encounter, and the projection kept both then.
   */
  restart(): void {
    this.currentStatus = 'active';
    this.activeCombatant = null;
    this.activeTurn = 0;
    this.orderVersion = null;
  }

  end(): void {
    this.currentStatus = 'ended';
    this.activeCombatant = null;
  }

  addCombatant(profile: CombatantProfile): void {
    this.roster.set(profile.combatantId, new Combatant(profile));
  }

  /** The combatant stays in the roster as removed; an active one takes the turn with it. */
  removeCombatant(combatantId: string): void {
    if (this.activeCombatant === combatantId) {
      this.activeCombatant = null;
      this.activeTurn = 0;
    }

    this.roster.get(combatantId)?.markRemoved();
  }

  /** Every combatant takes its entry's place, or none without an entry. */
  setInitiativeOrder(order: readonly InitiativeOrderEntry[]): void {
    for (const combatant of this.roster.values()) {
      combatant.placeInInitiative(order.find((entry) => entry.combatantId === combatant.id));
    }

    this.orderVersion = (this.orderVersion ?? 0) + 1;
  }

  advanceCounter(counterKey: string, amount: number): void {
    this.counterValues.set(counterKey, (this.counterValues.get(counterKey) ?? 0) + amount);
  }

  startTurn(combatantId: string, turnNumber: number): void {
    this.activeCombatant = combatantId;
    this.activeTurn = turnNumber;
  }

  /**
   * The combatants leave the roster without a trace; when `clearActiveCombatant` is set, the
   * encounter loses its active combatant and keeps the turn number.
   */
  detachCombatants(combatantIds: readonly string[], clearActiveCombatant: boolean): void {
    for (const combatantId of combatantIds) {
      this.roster.delete(combatantId);
    }

    if (clearActiveCombatant) {
      this.activeCombatant = null;
    }
  }
}
