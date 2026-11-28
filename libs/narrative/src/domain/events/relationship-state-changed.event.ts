import type { Visibility } from '@storywarden/shared/domain';
import type { NarrativePromotion } from '../relationship-state.types';
import type { RefPayload } from './ref-payload';

/** What `relationship_state_changed` records: the relationship after the change. */
export type RelationshipStateChangedPayload = {
  stateId: string;
  kind: string;
  source: RefPayload;
  target: RefPayload;
  summary: string;
  visibility: Visibility;
  promotion: NarrativePromotion;
  status: 'active' | 'retired' | 'superseded';
  strengthValue: number | null;
  rankKey: string | null;
};

/** A relationship was added to the campaign `campaignId`, or its summary and values changed. */
export class RelationshipStateChangedEvent {
  constructor(
    readonly campaignId: string,
    readonly payload: RelationshipStateChangedPayload
  ) {}
}
