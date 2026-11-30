import { VersionedAggregateRoot, type RuntimeSubjectRef } from '@storywarden/shared/domain';
import { ActiveEncounterNotFoundError } from './active-encounter-not-found.error';
import { ActiveRestNotFoundError } from './active-rest-not-found.error';
import {
  requireCounter,
  requireRestKind,
  requireTravelPace,
  slotsOpenedOn,
  type ActionSlotTrigger
} from './combat-definitions';
import type {
  AddCombatantRequest,
  AdvanceRoundRequest,
  AdvanceTimeRequest,
  CombatDefinitionsDocument,
  CombatTurnRequest,
  CompleteRestRequest,
  ConsumeActionSlotRequest,
  InterruptRestRequest,
  RemoveCombatantRequest,
  SetInitiativeOrderRequest,
  SetTravelPaceRequest,
  StartCombatRequest,
  StartRestRequest
} from './combat.types';
import { DuplicateCombatantError } from './duplicate-combatant.error';
import { Encounter } from './encounter';
import { EncounterAlreadyExistsError } from './encounter-already-exists.error';
import { EncounterCombatantNotFoundError } from './encounter-combatant-not-found.error';
import { ActionSlotConsumedEvent } from './events/action-slot-consumed.event';
import { ActionSlotOpenedEvent } from './events/action-slot-opened.event';
import { CombatEndedEvent } from './events/combat-ended.event';
import { CombatStartedEvent } from './events/combat-started.event';
import { CombatTurnEndedEvent } from './events/combat-turn-ended.event';
import { CombatTurnStartedEvent } from './events/combat-turn-started.event';
import { CombatantAddedEvent } from './events/combatant-added.event';
import { CombatantsDetachedEvent } from './events/combatants-detached.event';
import { CombatantRemovedEvent } from './events/combatant-removed.event';
import { InitiativeOrderSetEvent } from './events/initiative-order-set.event';
import { RestCompletedEvent } from './events/rest-completed.event';
import { RestInterruptedEvent } from './events/rest-interrupted.event';
import { RestStartedEvent } from './events/rest-started.event';
import { RoundAdvancedEvent } from './events/round-advanced.event';
import { TimeAdvancedEvent } from './events/time-advanced.event';
import { TravelPaceSetEvent } from './events/travel-pace-set.event';
import type {
  CharacterSubject,
  CombatantProfile,
  ProgressionPayloadByKind
} from './progression-record.types';
import { uniqueCharacterSubjects } from './rest-subjects';
import { StateOfAnotherSessionError } from './state-of-another-session.error';

/** A travel of the session: its pace, and whether it is still the one the session travels by. */
export interface SessionTravel {
  readonly id: string;
  readonly paceId: string;
  readonly status: 'active' | 'ended';
  /** The payload of the `travel_pace_set` record that set it; the projected state keeps it. */
  readonly lastChange: ProgressionPayloadByKind['travel_pace_set'];
}

/** The payload of a record that starts, completes or interrupts a rest. */
type RestChange = ProgressionPayloadByKind['rest_started' | 'rest_completed' | 'rest_interrupted'];

/** A rest of the session: its kind, whether it is still in progress, and who rests. */
export interface SessionRest {
  readonly id: string;
  readonly restKindId: string;
  readonly status: 'in_progress' | 'completed' | 'interrupted';
  /** The resting characters, as the `rest_started` record that opened it names them. */
  readonly subjects: readonly CharacterSubject[];
  /** The payload of the record that last changed it; the projected state keeps it. */
  readonly lastChange: RestChange;
}

// Copies only the roster fields, so the payload matches its schema whatever else the request
// carries.
function rosterFieldsOf(combatant: CombatantProfile): CombatantProfile {
  return {
    combatantId: combatant.combatantId,
    displayName: combatant.displayName,
    subject: combatant.subject,
    ...(combatant.sideKey === undefined ? {} : { sideKey: combatant.sideKey })
  };
}

/** A `start_combat` roster names each combatant id once. */
function requireUniqueCombatantIds(combatants: readonly CombatantProfile[]): void {
  const seen = new Set<string>();

  for (const { combatantId } of combatants) {
    if (seen.has(combatantId)) {
      throw DuplicateCombatantError.inStartingRoster(combatantId);
    }

    seen.add(combatantId);
  }
}

function requireInStartingRoster(combatants: readonly CombatantProfile[], combatantId: string) {
  if (!combatants.some((combatant) => combatant.combatantId === combatantId)) {
    throw new EncounterCombatantNotFoundError(combatantId);
  }
}

/**
 * The combat of one session, event-sourced: its encounters with their rosters, action slots and
 * counters, its elapsed time, travels and rests. Progression records are numbered per session, and
 * time, travel and rest share that sequence with the encounters, so the stream is the session and
 * the version is its last sequence number. Each command method checks the domain rules against the
 * state and the combat definitions of the pinned module, then applies the events that record the
 * change; the `on<Event>` handlers are the only code that changes the state, whether an event is
 * new or replayed from the session's records.
 */
export class CombatSession extends VersionedAggregateRoot {
  private activeEncounter: string | null = null;
  private activeTravel: string | null = null;
  private activeRest: string | null = null;
  private readonly encounterMap = new Map<string, Encounter>();
  private readonly elapsedTotals = new Map<string, number>();
  private readonly travelMap = new Map<string, SessionTravel>();
  private readonly restMap = new Map<string, SessionRest>();

  get activeEncounterId(): string | null {
    return this.activeEncounter;
  }

  get activeTravelStateId(): string | null {
    return this.activeTravel;
  }

  get activeRestStateId(): string | null {
    return this.activeRest;
  }

  /** Every encounter the session started, ended ones included. */
  get encounters(): readonly Encounter[] {
    return [...this.encounterMap.values()];
  }

  /** The session's elapsed time, as a total per unit. */
  get elapsed(): ReadonlyMap<string, number> {
    return this.elapsedTotals;
  }

  get travels(): readonly SessionTravel[] {
    return [...this.travelMap.values()];
  }

  get rests(): readonly SessionRest[] {
    return [...this.restMap.values()];
  }

  encounter(encounterId: string): Encounter | undefined {
    return this.encounterMap.get(encounterId);
  }

  /**
   * Starts the encounter `encounterId` with its roster and initiative order, the first round, and
   * the first turn of its active combatant, whose turn and round slots open. `encounterIdInUse`
   * tells whether another session's encounter already has the id: an encounter id names one
   * encounter for good, in every session.
   */
  startCombat(
    encounterId: string,
    request: StartCombatRequest,
    definitions: CombatDefinitionsDocument,
    encounterIdInUse: boolean
  ): void {
    requireCounter(definitions, request.counterKey);
    requireUniqueCombatantIds(request.combatants);
    requireInStartingRoster(request.combatants, request.activeCombatantId);

    for (const entry of request.initiativeOrder) {
      requireInStartingRoster(request.combatants, entry.combatantId);
    }

    if (encounterIdInUse || this.encounterMap.has(encounterId)) {
      throw new EncounterAlreadyExistsError(encounterId);
    }

    const { counterKey, activeCombatantId } = request;

    this.apply(new CombatStartedEvent(this.id, encounterId));

    for (const combatant of request.combatants) {
      this.apply(new CombatantAddedEvent(this.id, encounterId, rosterFieldsOf(combatant)));
    }

    this.apply(new InitiativeOrderSetEvent(this.id, encounterId, request.initiativeOrder));
    this.apply(new RoundAdvancedEvent(this.id, encounterId, counterKey, 1));
    this.apply(new CombatTurnStartedEvent(this.id, encounterId, activeCombatantId, 1));
    this.openActionSlots(definitions, encounterId, activeCombatantId, 'turn_started');
    this.openActionSlots(definitions, encounterId, activeCombatantId, 'round_advanced');
  }

  endCombat(encounterId: string): void {
    this.requireActiveEncounter(encounterId);
    this.apply(new CombatEndedEvent(this.id, encounterId));
  }

  addCombatant(request: AddCombatantRequest): void {
    this.requireActiveEncounter(request.encounterId).requireNewCombatant(request.combatantId);
    this.apply(new CombatantAddedEvent(this.id, request.encounterId, rosterFieldsOf(request)));
  }

  removeCombatant({ encounterId, combatantId }: RemoveCombatantRequest): void {
    this.requireActiveEncounter(encounterId).requireActiveCombatant(combatantId);
    this.apply(new CombatantRemovedEvent(this.id, encounterId, combatantId));
  }

  /**
   * Takes the subject's combatants out of every encounter of the session without a trace, for
   * characters' removal of the encounter entity they stand for, and returns their ids, encounter
   * by encounter in the order the session started them. An entity may join encounters other than
   * the one it was instantiated into, and it leaves all of them: each encounter it had combatants
   * in records one detachment. Ended encounters and removed combatants are reached too, since the
   * entity leaves every roster. An active combatant leaves the active place empty and the turn
   * number as it is. A subject without combatants in the session records nothing.
   */
  detachSubjectCombatants(subject: RuntimeSubjectRef): string[] {
    return this.encounters.flatMap((encounter) => this.detachFrom(encounter, subject));
  }

  setInitiativeOrder({ encounterId, order }: SetInitiativeOrderRequest): void {
    this.requireActiveEncounter(encounterId).requireRanksRoster(order);
    this.apply(new InitiativeOrderSetEvent(this.id, encounterId, order));
  }

  advanceRound(request: AdvanceRoundRequest, definitions: CombatDefinitionsDocument): void {
    const { encounterId, counterKey, amount } = request;

    this.requireActiveEncounter(encounterId);
    requireCounter(definitions, counterKey);
    this.apply(new RoundAdvancedEvent(this.id, encounterId, counterKey, amount));
  }

  /** The combatant takes the turn and becomes the active one; its turn slots open. */
  startCombatTurn(request: CombatTurnRequest, definitions: CombatDefinitionsDocument): void {
    const { encounterId, combatantId, turnNumber } = request;

    this.requireActiveEncounter(encounterId).requireActiveCombatant(combatantId);
    this.apply(new CombatTurnStartedEvent(this.id, encounterId, combatantId, turnNumber));
    this.openActionSlots(definitions, encounterId, combatantId, 'turn_started');
  }

  endCombatTurn({ encounterId, combatantId, turnNumber }: CombatTurnRequest): void {
    this.requireActiveEncounter(encounterId).requireActiveCombatant(combatantId);
    this.apply(new CombatTurnEndedEvent(this.id, encounterId, combatantId, turnNumber));
  }

  consumeActionSlot({ encounterId, combatantId, slotKey }: ConsumeActionSlotRequest): void {
    this.requireActiveEncounter(encounterId)
      .requireActiveCombatant(combatantId)
      .requireOpenSlot(slotKey);
    this.apply(new ActionSlotConsumedEvent(this.id, encounterId, combatantId, slotKey));
  }

  advanceTime({ unit, amount }: AdvanceTimeRequest): void {
    this.apply(new TimeAdvancedEvent(this.id, unit, amount));
  }

  /**
   * The session travels at the pace, as the travel `travelStateId`. `ofAnotherSession` tells
   * whether that id names another session's travel, which this session cannot see.
   */
  setTravelPace(
    travelStateId: string,
    { paceId }: SetTravelPaceRequest,
    definitions: CombatDefinitionsDocument,
    ofAnotherSession: boolean
  ): void {
    requireTravelPace(definitions, paceId);

    if (ofAnotherSession) {
      throw StateOfAnotherSessionError.travel(travelStateId);
    }

    this.apply(new TravelPaceSetEvent(this.id, travelStateId, paceId));
  }

  /**
   * The characters start the rest `restStateId`. `ofAnotherSession` tells whether that id names
   * another session's rest, which this session cannot see.
   */
  startRest(
    restStateId: string,
    { restKindId, subjects }: StartRestRequest,
    definitions: CombatDefinitionsDocument,
    ofAnotherSession: boolean
  ): void {
    requireRestKind(definitions, restKindId);

    if (ofAnotherSession) {
      throw StateOfAnotherSessionError.rest(restStateId);
    }

    this.apply(
      new RestStartedEvent(
        this.id,
        restStateId,
        restKindId,
        subjects.map(({ id }) => ({ kind: 'character', id }))
      )
    );
  }

  /** Completes the rest in progress; each resting character gets its kind's recoveries once. */
  completeRest(request: CompleteRestRequest, definitions: CombatDefinitionsDocument): void {
    const rest = this.requireActiveRest(request.restStateId);
    const restKind = requireRestKind(definitions, rest.restKindId);

    this.apply(
      new RestCompletedEvent(this.id, {
        restStateId: request.restStateId,
        restKindId: rest.restKindId,
        elapsedUnit: request.elapsed.unit,
        elapsedAmount: request.elapsed.amount,
        interrupted: request.interrupted,
        subjects: uniqueCharacterSubjects(rest.subjects),
        completionRecoveries: restKind.completionRecoveries
      })
    );
  }

  interruptRest({ restStateId }: InterruptRestRequest): void {
    const rest = this.requireActiveRest(restStateId);

    this.apply(new RestInterruptedEvent(this.id, restStateId, rest.restKindId));
  }

  // The event handlers. A replayed record can name an encounter this session's stream never
  // started: a database written while commands could still reach another session's encounter
  // holds such records. That encounter belongs to its own session, so the handlers leave it out.

  protected onCombatStartedEvent({ encounterId }: CombatStartedEvent): void {
    const encounter = this.encounterMap.get(encounterId);

    if (encounter) {
      encounter.restart();
    } else {
      this.encounterMap.set(encounterId, new Encounter(encounterId));
    }

    this.activeEncounter = encounterId;
  }

  // Ending any encounter clears the session's active encounter, as the projection always did.
  protected onCombatEndedEvent({ encounterId }: CombatEndedEvent): void {
    this.encounterMap.get(encounterId)?.end();
    this.activeEncounter = null;
  }

  protected onCombatantAddedEvent({ encounterId, combatant }: CombatantAddedEvent): void {
    this.encounterMap.get(encounterId)?.addCombatant(combatant);
  }

  protected onCombatantRemovedEvent({ encounterId, combatantId }: CombatantRemovedEvent): void {
    this.encounterMap.get(encounterId)?.removeCombatant(combatantId);
  }

  protected onInitiativeOrderSetEvent({ encounterId, order }: InitiativeOrderSetEvent): void {
    this.encounterMap.get(encounterId)?.setInitiativeOrder(order);
  }

  protected onRoundAdvancedEvent({ encounterId, counterKey, amount }: RoundAdvancedEvent): void {
    this.encounterMap.get(encounterId)?.advanceCounter(counterKey, amount);
  }

  protected onCombatTurnStartedEvent(event: CombatTurnStartedEvent): void {
    this.encounterMap.get(event.encounterId)?.startTurn(event.combatantId, event.turnNumber);
  }

  protected onActionSlotOpenedEvent(event: ActionSlotOpenedEvent): void {
    this.encounterMap
      .get(event.encounterId)
      ?.combatant(event.combatantId)
      ?.setSlot(event.slotKey, 'open');
  }

  protected onActionSlotConsumedEvent(event: ActionSlotConsumedEvent): void {
    this.encounterMap
      .get(event.encounterId)
      ?.combatant(event.combatantId)
      ?.setSlot(event.slotKey, 'consumed');
  }

  protected onCombatantsDetachedEvent(event: CombatantsDetachedEvent): void {
    this.encounterMap
      .get(event.encounterId)
      ?.detachCombatants(event.combatantIds, event.activeCombatantCleared);
  }

  protected onTimeAdvancedEvent({ unit, amount }: TimeAdvancedEvent): void {
    this.elapsedTotals.set(unit, (this.elapsedTotals.get(unit) ?? 0) + amount);
  }

  // The new travel ends the one the session traveled by.
  protected onTravelPaceSetEvent({ travelStateId, paceId }: TravelPaceSetEvent): void {
    const previous = this.activeTravelState();

    if (previous && previous.id !== travelStateId) {
      this.travelMap.set(previous.id, { ...previous, status: 'ended' });
    }

    this.travelMap.set(travelStateId, {
      id: travelStateId,
      paceId,
      status: 'active',
      lastChange: { travelStateId, paceId }
    });
    this.activeTravel = travelStateId;
  }

  // The new rest interrupts the one in progress.
  protected onRestStartedEvent({ restStateId, restKindId, subjects }: RestStartedEvent): void {
    const previous = this.activeRestState();

    if (previous && previous.id !== restStateId) {
      this.restMap.set(previous.id, { ...previous, status: 'interrupted' });
    }

    this.restMap.set(restStateId, {
      id: restStateId,
      restKindId,
      status: 'in_progress',
      subjects,
      lastChange: { restStateId, restKindId, subjects: [...subjects] }
    });
    this.activeRest = restStateId;
  }

  protected onRestCompletedEvent({ completion }: RestCompletedEvent): void {
    this.endRest(completion.restStateId, completion.restKindId, 'completed', completion);
  }

  protected onRestInterruptedEvent({ restStateId, restKindId }: RestInterruptedEvent): void {
    this.endRest(restStateId, restKindId, 'interrupted', { restStateId, restKindId });
  }

  private endRest(
    restStateId: string,
    restKindId: string,
    status: 'completed' | 'interrupted',
    lastChange: RestChange
  ): void {
    this.restMap.set(restStateId, {
      id: restStateId,
      restKindId,
      status,
      subjects: this.restMap.get(restStateId)?.subjects ?? [],
      lastChange
    });
    this.activeRest = null;
  }

  /** Detaches the subject's combatants from one encounter, in one event, and returns their ids. */
  private detachFrom(encounter: Encounter, subject: RuntimeSubjectRef): string[] {
    const combatantIds = encounter.combatantsOf(subject).map((combatant) => combatant.id);

    if (combatantIds.length > 0) {
      const { activeCombatantId } = encounter;

      this.apply(
        new CombatantsDetachedEvent(
          this.id,
          encounter.id,
          [...combatantIds],
          activeCombatantId !== null && combatantIds.includes(activeCombatantId)
        )
      );
    }

    return combatantIds;
  }

  private requireActiveEncounter(encounterId: string): Encounter {
    const encounter = this.encounterMap.get(encounterId);

    if (!encounter?.isActive) {
      throw new ActiveEncounterNotFoundError(encounterId);
    }

    return encounter;
  }

  /** The travel the session points at, while it is still active. */
  private activeTravelState(): SessionTravel | undefined {
    const travel = this.activeTravel === null ? undefined : this.travelMap.get(this.activeTravel);

    return travel?.status === 'active' ? travel : undefined;
  }

  /** The rest the session points at, while it is still in progress. */
  private activeRestState(): SessionRest | undefined {
    const rest = this.activeRest === null ? undefined : this.restMap.get(this.activeRest);

    return rest?.status === 'in_progress' ? rest : undefined;
  }

  private requireActiveRest(restStateId: string): SessionRest {
    const rest = this.activeRestState();

    if (!rest || rest.id !== restStateId) {
      throw new ActiveRestNotFoundError(restStateId);
    }

    return rest;
  }

  private openActionSlots(
    definitions: CombatDefinitionsDocument,
    encounterId: string,
    combatantId: string,
    trigger: ActionSlotTrigger
  ): void {
    for (const slotKey of slotsOpenedOn(definitions, trigger)) {
      this.apply(new ActionSlotOpenedEvent(this.id, encounterId, combatantId, slotKey));
    }
  }
}
