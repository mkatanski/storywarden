import type { Visibility } from '@storywarden/shared/domain';
import type { NarrativePromotion } from '../relationship-state.types';
import type { RefPayload } from './ref-payload';

/** What `narrative_thread_changed` records: the thread after the change. */
export type NarrativeThreadChangedPayload = {
  stateId: string;
  kind: string;
  title: string;
  subject: RefPayload | undefined;
  target: RefPayload | undefined;
  summary: string;
  visibility: Visibility;
  promotion: NarrativePromotion;
  status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded';
};

/** A thread was opened in the campaign `campaignId`, or advanced. */
export class NarrativeThreadChangedEvent {
  constructor(
    readonly campaignId: string,
    readonly payload: NarrativeThreadChangedPayload
  ) {}
}
