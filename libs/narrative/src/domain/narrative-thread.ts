import type { Visibility } from '@storywarden/shared/domain';
import {
  NarrativeThreadChangedEvent,
  type NarrativeThreadChangedPayload
} from './events/narrative-thread-changed.event';
import { optionalRefPayload } from './events/ref-payload';
import { NarrativeLifecycleError } from './narrative-lifecycle.error';
import type { ThreadKind } from './narrative-kinds';
import { NarrativeState } from './narrative-state';
import type { NarrativeThreadRow } from './narrative-thread.types';
import type { NarrativePromotion } from './relationship-state.types';
import type { TypedRef } from './value-objects/typed-ref';

/** What a thread stores. */
export type NarrativeThreadData = Omit<NarrativeThreadRow, 'createdAt' | 'updatedAt'>;

/**
 * A thread as a request opens or advances it. Kind, refs, visibility and promotion are fixed once
 * the thread exists: advancing it may repeat them, never change them.
 */
export type NarrativeThreadChange = {
  kind: string;
  title: string;
  summary: string;
  subject?: TypedRef;
  target?: TypedRef;
  visibility?: Visibility;
  promotion?: NarrativePromotion;
  nextStatus?: 'open' | 'advanced';
};

/**
 * A durable story thread of a campaign, about a subject and a target. It opens, advances while
 * open (`open` or `advanced`), and ends `resolved`, `closed` or `superseded`; an ended thread is
 * not advanced again.
 */
export class NarrativeThread extends NarrativeState<
  'thread',
  NarrativeThreadData,
  NarrativeThreadChangedEvent
> {
  private constructor(data: NarrativeThreadData) {
    super('thread', data);
  }

  static restore(data: NarrativeThreadData): NarrativeThread {
    return new NarrativeThread({ ...data });
  }

  /** Opens a thread of `kind`, after checking its refs and visibility against the kind. */
  static open(
    id: string,
    campaignId: string,
    kind: ThreadKind,
    opening: NarrativeThreadChange
  ): NarrativeThread {
    const { subject, target } = opening;

    kind.assertRefs(subject, target);

    const thread = new NarrativeThread({
      id,
      campaignId,
      kind: kind.id,
      title: opening.title,
      subjectRefKind: subject?.kind ?? null,
      subjectRefId: subject?.id ?? null,
      targetRefKind: target?.kind ?? null,
      targetRefId: target?.id ?? null,
      summary: opening.summary,
      visibility: kind.visibility(opening.visibility),
      promotion: opening.promotion ?? 'none',
      status: opening.nextStatus ?? 'open'
    });

    thread.apply(
      new NarrativeThreadChangedEvent(
        campaignId,
        thread.payloadWith(opening.title, opening.summary, thread.status)
      )
    );
    return thread;
  }

  /**
   * Sets the title and summary, and the next status if the change names one. The change may repeat
   * the thread's kind, refs, visibility and promotion, not change them, and an ended thread does
   * not advance.
   */
  advance(change: NarrativeThreadChange): void {
    this.assertFixedFieldsKept(change);

    if (this.isTerminal) {
      throw NarrativeLifecycleError.terminal('advance', 'thread', this.id, this.status);
    }

    this.apply(
      new NarrativeThreadChangedEvent(
        this.campaignId,
        this.payloadWith(change.title, change.summary, change.nextStatus ?? this.status)
      )
    );
  }

  protected onNarrativeThreadChangedEvent(event: NarrativeThreadChangedEvent): void {
    const { title, summary, status } = event.payload;

    this.data = { ...this.data, title, summary, status };
  }

  private assertFixedFieldsKept(change: NarrativeThreadChange): void {
    const { data } = this;

    if (change.kind !== data.kind) {
      throw NarrativeLifecycleError.fixedField('thread', 'kind', this.id);
    }

    if (change.subject && !change.subject.isStoredAs(data.subjectRefKind, data.subjectRefId)) {
      throw NarrativeLifecycleError.fixedField('thread', 'subject', this.id);
    }

    if (change.target && !change.target.isStoredAs(data.targetRefKind, data.targetRefId)) {
      throw NarrativeLifecycleError.fixedField('thread', 'target', this.id);
    }

    if (change.visibility !== undefined && change.visibility !== data.visibility) {
      throw NarrativeLifecycleError.fixedField('thread', 'visibility', this.id);
    }

    if (change.promotion !== undefined && change.promotion !== data.promotion) {
      throw NarrativeLifecycleError.fixedField('thread', 'promotion', this.id);
    }
  }

  /** What `narrative_thread_changed` records for the thread with this title, summary and status. */
  private payloadWith(
    title: string,
    summary: string,
    status: NarrativeThreadData['status']
  ): NarrativeThreadChangedPayload {
    const { data } = this;

    return {
      stateId: this.id,
      kind: data.kind,
      title,
      subject: optionalRefPayload(data.subjectRefKind, data.subjectRefId),
      target: optionalRefPayload(data.targetRefKind, data.targetRefId),
      summary,
      visibility: data.visibility,
      promotion: data.promotion,
      status
    };
  }
}
