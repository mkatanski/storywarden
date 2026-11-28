import type { Visibility } from '@storywarden/shared/domain';
import type { NarrativeStateRow, NarrativeStateType } from '../narrative-state.types';
import type { NarrativePromotion } from '../relationship-state.types';

/** What `narrative_state_promoted` records: the new promotion, and the state's visibility and status. */
export type NarrativeStatePromotedPayload = {
  stateType: NarrativeStateType;
  stateId: string;
  promotion: NarrativePromotion;
  visibility: Visibility;
  status: NarrativeStateRow['status'];
};

/** A relationship, consequence or thread of the campaign `campaignId` got a new promotion. */
export class NarrativeStatePromotedEvent {
  constructor(
    readonly campaignId: string,
    readonly payload: NarrativeStatePromotedPayload
  ) {}
}
