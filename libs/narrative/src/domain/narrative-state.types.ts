import type { Visibility } from '@storywarden/shared/domain';
import type { NarrativeConsequenceRow } from './narrative-consequence.types';
import type { NarrativeRef } from './narrative.types';
import type { NarrativeThreadRow } from './narrative-thread.types';
import type { NarrativePromotion, RelationshipStateRow } from './relationship-state.types';

export type { NarrativeRef } from './narrative.types';

export type NarrativeStateType = 'relationship' | 'consequence' | 'thread';
export type NarrativeTerminalStatus = 'resolved' | 'superseded' | 'retired' | 'closed';

export type NarrativeStateRow = RelationshipStateRow | NarrativeConsequenceRow | NarrativeThreadRow;

/** The campaign's relationship, consequence and thread rows, as `list_narrative_state` returns them. */
export type NarrativeStateSnapshot = {
  relationships: RelationshipStateRow[];
  consequences: NarrativeConsequenceRow[];
  threads: NarrativeThreadRow[];
};

/** An NPC or location to register in the campaign, or to refresh when it is registered. */
export type RegisterNarrativeRefInput = {
  refKind: 'npc' | 'location';
  refId: string;
  displayName: string;
  metadata?: Record<string, unknown>;
};

/**
 * Why a new relationship supersedes the active one with the same kind and endpoints: the reason
 * the old one's resolution records.
 */
export type RelationshipSupersession = {
  reasonCode: string;
};

/**
 * A relationship to add, or the new summary and values of the active one with the same kind and
 * endpoints. With `supersedes`, a new relationship that replaces the active one instead.
 */
export type RelationshipStateInput = {
  kind: string;
  source: NarrativeRef;
  target: NarrativeRef;
  summary: string;
  visibility?: Visibility;
  promotion?: NarrativePromotion;
  strengthValue?: number;
  rankKey?: string;
  supersedes?: RelationshipSupersession;
};

/** A consequence to record. */
export type NarrativeConsequenceInput = {
  kind: string;
  subject?: NarrativeRef;
  target?: NarrativeRef;
  scope: 'scene' | 'session' | 'campaign';
  summary: string;
  detail: Record<string, unknown>;
  visibility?: Visibility;
  promotion?: NarrativePromotion;
};

/** A thread to open, or the thread `threadId` names, to advance. */
export type NarrativeThreadInput = {
  threadId?: string;
  kind: string;
  title: string;
  subject?: NarrativeRef;
  target?: NarrativeRef;
  summary: string;
  visibility?: Visibility;
  promotion?: NarrativePromotion;
  nextStatus?: 'open' | 'advanced';
};

export type PromoteNarrativeStateInput = {
  stateType: NarrativeStateType;
  stateId: string;
  promotion: NarrativePromotion;
};

export type ResolveNarrativeStateInput = {
  stateType: NarrativeStateType;
  stateId: string;
  terminalStatus: NarrativeTerminalStatus;
  reasonCode: string;
  replacementStateId?: string;
};

/** A state's move into a terminal status, as `resolve_narrative_state` reports it. */
export type NarrativeStateResolution = {
  stateType: NarrativeStateType;
  stateId: string;
  fromStatus: NarrativeStateRow['status'];
  toStatus: NarrativeTerminalStatus;
  reasonCode: string;
  row: NarrativeStateRow;
  replacementStateId?: string;
};
