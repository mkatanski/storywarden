import type { Visibility } from '@storywarden/shared/domain';
import type {
  NarrativeStateRow,
  NarrativeStateType,
  NarrativeTerminalStatus
} from '../narrative-state.types';

/** What `narrative_state_resolved` records: the transition, its reason and the state's visibility. */
export type NarrativeStateResolvedPayload = {
  stateType: NarrativeStateType;
  stateId: string;
  fromStatus: NarrativeStateRow['status'];
  toStatus: NarrativeTerminalStatus;
  reasonCode: string;
  replacementStateId: string | undefined;
  visibility: Visibility;
};

/** A relationship, consequence or thread of the campaign `campaignId` reached a terminal status. */
export class NarrativeStateResolvedEvent {
  constructor(
    readonly campaignId: string,
    readonly payload: NarrativeStateResolvedPayload
  ) {}
}
