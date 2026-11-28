import { Entity, type RuntimeSubjectRef } from '@storywarden/shared/domain';
import { ActionSlotNotOpenError } from './action-slot-not-open.error';
import type { CombatantProfile, InitiativeOrderEntry } from './progression-record.types';

export type ParticipationStatus = 'active' | 'removed' | 'defeated';

export type ActionSlotState = 'open' | 'consumed' | 'unavailable';

/**
 * One combatant of an encounter: the subject it stands for, its place in the initiative order and
 * its action slots. It belongs to its encounter's session, whose event handlers are the only
 * callers of its changing methods.
 */
export class Combatant extends Entity {
  readonly subject: RuntimeSubjectRef;
  readonly displayName: string;
  readonly sideKey: string | null;
  private status: ParticipationStatus = 'active';
  private initiative: InitiativeOrderEntry | null = null;
  private readonly slots = new Map<string, ActionSlotState>();

  constructor(profile: CombatantProfile) {
    super(profile.combatantId);
    this.subject = profile.subject;
    this.displayName = profile.displayName;
    this.sideKey = profile.sideKey ?? null;
  }

  get participationStatus(): ParticipationStatus {
    return this.status;
  }

  get initiativeRank(): number | null {
    return this.initiative?.rank ?? null;
  }

  get initiativeScore(): number | null {
    return this.initiative?.score ?? null;
  }

  get tieBreaker(): number | null {
    return this.initiative?.tieBreaker ?? null;
  }

  /** Its action slots and their states, in the order they first opened. */
  get actionSlots(): ReadonlyMap<string, ActionSlotState> {
    return this.slots;
  }

  /** Whether it still takes part in the encounter: not removed and not defeated. */
  get isActive(): boolean {
    return this.status === 'active';
  }

  requireOpenSlot(slotKey: string): void {
    if (this.slots.get(slotKey) !== 'open') {
      throw new ActionSlotNotOpenError(slotKey);
    }
  }

  /** Takes the place `entry` gives it in a new initiative order, or none without an entry. */
  placeInInitiative(entry: InitiativeOrderEntry | undefined): void {
    this.initiative = entry ?? null;
  }

  setSlot(slotKey: string, state: ActionSlotState): void {
    this.slots.set(slotKey, state);
  }

  /** Leaves the encounter: it stays in the roster as removed, without action slots. */
  markRemoved(): void {
    this.status = 'removed';
    this.slots.clear();
  }
}
