import type { Visibility } from '@storywarden/shared/domain';

/** A narrative influence recorded during a turn, waiting for the turn's GM response. */
export type PendingNarrativeInfluenceRow = {
  explanationRef: string;
  turnId: string;
  policyVersionId: number;
  stateIds: string[];
  visibility: Visibility;
  decisionKind: 'narrative_influence';
  summary: string;
  createdAt: string;
};

/** A pending influence whose turn has a GM response event, with that event's id. */
export type FinalizablePendingNarrativeInfluenceRow = PendingNarrativeInfluenceRow & {
  outcomeEventId: number;
};
