import type { Visibility } from '@storywarden/shared/domain';
import {
  RelationshipStateChangedEvent,
  type RelationshipStateChangedPayload
} from './events/relationship-state-changed.event';
import { NarrativeLifecycleError } from './narrative-lifecycle.error';
import type { RelationshipKind } from './narrative-kinds';
import { NarrativeState } from './narrative-state';
import type { NarrativePromotion, RelationshipStateRow } from './relationship-state.types';
import type { TypedRef } from './value-objects/typed-ref';

/** What a relationship stores. */
export type RelationshipStateData = Omit<RelationshipStateRow, 'createdAt' | 'updatedAt'>;

/**
 * A relationship as a request adds or updates it. Visibility and promotion are fixed once the
 * relationship exists: an update may repeat them, never change them.
 */
export type RelationshipChange = {
  summary: string;
  visibility?: Visibility;
  promotion?: NarrativePromotion;
  strengthValue?: number;
  rankKey?: string;
};

/**
 * An edge between two refs of a campaign, of one kind. It is `active` until it ends `retired` or
 * `superseded`; an ended relationship is not updated again. A campaign has at most one active
 * relationship of a kind between the same endpoints, and a new relationship may take the kind
 * and endpoints of an ended one without changing it, or supersede the active one. An update sets
 * its summary and values: a value the update leaves out is cleared.
 */
export class RelationshipState extends NarrativeState<
  'relationship',
  RelationshipStateData,
  RelationshipStateChangedEvent
> {
  private constructor(data: RelationshipStateData) {
    super('relationship', data);
  }

  static restore(data: RelationshipStateData): RelationshipState {
    return new RelationshipState({ ...data });
  }

  /**
   * Adds an active relationship of `kind` between `endpoints`, in the order the kind stores them,
   * with the kind's visibility or an override it allows.
   */
  static create(
    id: string,
    campaignId: string,
    kind: RelationshipKind,
    endpoints: { source: TypedRef; target: TypedRef },
    change: RelationshipChange
  ): RelationshipState {
    const relationship = new RelationshipState({
      id,
      campaignId,
      kind: kind.id,
      sourceRefKind: endpoints.source.kind,
      sourceRefId: endpoints.source.id,
      targetRefKind: endpoints.target.kind,
      targetRefId: endpoints.target.id,
      summary: change.summary,
      visibility: kind.visibility(change.visibility),
      promotion: change.promotion ?? 'none',
      status: 'active',
      strengthValue: change.strengthValue ?? null,
      rankKey: change.rankKey ?? null
    });

    relationship.apply(
      new RelationshipStateChangedEvent(campaignId, relationship.payloadWith(change))
    );
    return relationship;
  }

  /**
   * Sets the summary and values. The change may repeat the relationship's visibility and
   * promotion, not change them, and an ended relationship is not updated.
   */
  update(change: RelationshipChange): void {
    if (change.visibility !== undefined && change.visibility !== this.visibility) {
      throw NarrativeLifecycleError.fixedField('relationship', 'visibility', this.id);
    }

    if (change.promotion !== undefined && change.promotion !== this.promotion) {
      throw NarrativeLifecycleError.fixedField('relationship', 'promotion', this.id);
    }

    if (this.isTerminal) {
      throw NarrativeLifecycleError.terminal('update', 'relationship', this.id, this.status);
    }

    this.apply(new RelationshipStateChangedEvent(this.campaignId, this.payloadWith(change)));
  }

  /**
   * Ends this relationship `superseded`, for `reasonCode`, and returns the relationship that
   * replaces it: a new active one with the id `successorId`, this one's kind and endpoints, and
   * the summary and values of `change`, as `create` adds one. It takes the visibility and
   * promotion `change` gives, and this one's where `change` leaves them out, as an update keeps
   * them: a hidden relationship is not revealed because a call did not repeat its visibility. This
   * one's resolution names the new one as its replacement. The successor is checked first, so a
   * refused one leaves this relationship as it was; an ended relationship is not superseded.
   */
  supersede(
    successorId: string,
    kind: RelationshipKind,
    endpoints: { source: TypedRef; target: TypedRef },
    change: RelationshipChange,
    reasonCode: string
  ): RelationshipState {
    const { data } = this;
    const sameKey =
      kind.id === data.kind &&
      endpoints.source.isStoredAs(data.sourceRefKind, data.sourceRefId) &&
      endpoints.target.isStoredAs(data.targetRefKind, data.targetRefId);

    if (!sameKey) {
      throw NarrativeLifecycleError.successorKey(this.id);
    }

    const successor = RelationshipState.create(successorId, this.campaignId, kind, endpoints, {
      ...change,
      visibility: change.visibility ?? data.visibility,
      promotion: change.promotion ?? data.promotion
    });

    this.resolve('superseded', reasonCode, successor.id);
    return successor;
  }

  protected onRelationshipStateChangedEvent(event: RelationshipStateChangedEvent): void {
    const { summary, strengthValue, rankKey } = event.payload;

    this.data = { ...this.data, summary, strengthValue, rankKey };
  }

  /** What `relationship_state_changed` records for the relationship with this change applied. */
  private payloadWith(change: RelationshipChange): RelationshipStateChangedPayload {
    const { data } = this;

    return {
      stateId: this.id,
      kind: data.kind,
      source: { kind: data.sourceRefKind, id: data.sourceRefId },
      target: { kind: data.targetRefKind, id: data.targetRefId },
      summary: change.summary,
      visibility: data.visibility,
      promotion: data.promotion,
      status: data.status,
      strengthValue: change.strengthValue ?? null,
      rankKey: change.rankKey ?? null
    };
  }
}
