import type { IEvent } from '@nestjs/cqrs';
import { AggregateRoot, type Visibility } from '@storywarden/shared/domain';
import { NarrativeStatePromotedEvent } from './events/narrative-state-promoted.event';
import { NarrativeStateResolvedEvent } from './events/narrative-state-resolved.event';
import { NarrativeLifecycleError } from './narrative-lifecycle.error';
import type {
  NarrativeStateRow,
  NarrativeStateType,
  NarrativeTerminalStatus
} from './narrative-state.types';
import type { NarrativePromotion } from './relationship-state.types';

/** The terminal statuses of each state type: where a resolution may move a state of that type. */
const TERMINAL_STATUSES: Record<NarrativeStateType, readonly string[]> = {
  relationship: ['retired', 'superseded'],
  consequence: ['resolved', 'superseded', 'retired'],
  thread: ['resolved', 'closed', 'superseded']
};

/** Whether `status` is a terminal status of states of `stateType`. */
function isTerminalStatusOf(stateType: NarrativeStateType, status: string): boolean {
  return TERMINAL_STATUSES[stateType].includes(status);
}

/**
 * Checks what a resolution asks for before its state is looked up: a reason, and a terminal status
 * that states of its type have.
 */
export function assertResolutionRequest(
  stateType: NarrativeStateType,
  terminalStatus: NarrativeTerminalStatus,
  reasonCode: string
): void {
  if (reasonCode.trim().length === 0) {
    throw NarrativeLifecycleError.missingReasonCode();
  }

  if (!isTerminalStatusOf(stateType, terminalStatus)) {
    throw NarrativeLifecycleError.terminalStatus(stateType);
  }
}

/** The fields every narrative state stores. */
export type NarrativeStateData = {
  id: string;
  campaignId: string;
  visibility: Visibility;
  promotion: NarrativePromotion;
  status: NarrativeStateRow['status'];
};

/**
 * A relationship, consequence or thread of a campaign: an aggregate with a lifecycle. Its status
 * starts open (`active`, or a thread's `open` and `advanced`) and ends in one of the terminal
 * statuses of its type, after which its status never changes again (promotion still can). Its
 * promotion says whether it reaches the GM context or is a candidate for mechanics, and changes
 * only by promotion. Each change is recorded as the event the audit log mirrors.
 */
export abstract class NarrativeState<
  TType extends NarrativeStateType,
  TData extends NarrativeStateData,
  TEvent extends IEvent
> extends AggregateRoot<TEvent | NarrativeStatePromotedEvent | NarrativeStateResolvedEvent> {
  protected constructor(
    readonly stateType: TType,
    protected data: TData
  ) {
    super(data.id);
  }

  get campaignId(): string {
    return this.data.campaignId;
  }

  get visibility(): Visibility {
    return this.data.visibility;
  }

  get promotion(): NarrativePromotion {
    return this.data.promotion;
  }

  get status(): TData['status'] {
    return this.data.status;
  }

  /** Whether the state reached the end of its lifecycle. */
  get isTerminal(): boolean {
    return isTerminalStatusOf(this.stateType, this.data.status);
  }

  /** The state as its repository stores it. */
  toData(): TData {
    return { ...this.data };
  }

  /** Moves the state into another promotion tier, whatever its status. */
  promote(promotion: NarrativePromotion): void {
    this.apply(
      new NarrativeStatePromotedEvent(this.campaignId, {
        stateType: this.stateType,
        stateId: this.id,
        promotion,
        visibility: this.visibility,
        status: this.status
      })
    );
  }

  /**
   * Moves the state into a terminal status of its type, for `reasonCode`, optionally naming the
   * state that replaces it. A state that is already terminal stays as it is, and a state cannot
   * replace itself.
   */
  resolve(
    terminalStatus: NarrativeTerminalStatus,
    reasonCode: string,
    replacementStateId?: string
  ): void {
    assertResolutionRequest(this.stateType, terminalStatus, reasonCode);

    if (this.isTerminal) {
      throw NarrativeLifecycleError.terminal('resolve', this.stateType, this.id, this.status);
    }

    if (replacementStateId === this.id) {
      throw NarrativeLifecycleError.selfReplacement(this.stateType, this.id);
    }

    this.apply(
      new NarrativeStateResolvedEvent(this.campaignId, {
        stateType: this.stateType,
        stateId: this.id,
        fromStatus: this.status,
        toStatus: terminalStatus,
        reasonCode,
        replacementStateId,
        visibility: this.visibility
      })
    );
  }

  protected onNarrativeStatePromotedEvent(event: NarrativeStatePromotedEvent): void {
    this.data = { ...this.data, promotion: event.payload.promotion };
  }

  protected onNarrativeStateResolvedEvent(event: NarrativeStateResolvedEvent): void {
    this.data = { ...this.data, status: event.payload.toStatus };
  }
}
