import type { Visibility } from '@storywarden/shared/domain';
import type { NarrativePromotion } from '../relationship-state.types';
import type { RefPayload } from './ref-payload';

/** What `narrative_consequence_recorded` records: the consequence, with its detail parsed. */
export type NarrativeConsequenceRecordedPayload = {
  stateId: string;
  kind: string;
  subject: RefPayload | undefined;
  target: RefPayload | undefined;
  scope: 'scene' | 'session' | 'campaign';
  summary: string;
  detail: unknown;
  visibility: Visibility;
  promotion: NarrativePromotion;
  status: 'active' | 'resolved' | 'superseded' | 'retired';
};

/** A consequence was recorded in the campaign `campaignId`. */
export class NarrativeConsequenceRecordedEvent {
  constructor(
    readonly campaignId: string,
    readonly payload: NarrativeConsequenceRecordedPayload
  ) {}
}
