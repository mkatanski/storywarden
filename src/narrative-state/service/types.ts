import type { Visibility } from '../../audit/types.js';
import type { NarrativeConsequenceRow } from '../../db/repositories/narrative-consequence-repository.js';
import type { NarrativeRefRow } from '../../db/repositories/narrative-ref-repository.js';
import type { NarrativeThreadRow } from '../../db/repositories/narrative-thread-repository.js';
import type {
  NarrativePromotion,
  RelationshipStateRow
} from '../../db/repositories/relationship-state-repository.js';
import type { NarrativeDefinitionsDocument } from '../types.js';

export type NarrativeRef =
  | { kind: 'character'; id: string }
  | { kind: 'npc'; id: string }
  | { kind: 'location'; id: string }
  | { kind: 'campaign'; id: string };

export type NarrativeStateType = 'relationship' | 'consequence' | 'thread';
export type NarrativeTerminalStatus = 'resolved' | 'superseded' | 'retired' | 'closed';

export type NarrativeStateRow = RelationshipStateRow | NarrativeConsequenceRow | NarrativeThreadRow;

export type NarrativeRefResolver = {
  assertResolvable(ref: NarrativeRef): NarrativeRef;
};

export type NarrativeRefStore = {
  upsert(input: {
    campaignId: string;
    refKind: 'npc' | 'location';
    refId: string;
    displayName: string;
    status: 'active' | 'retired';
    metadataJson: string;
  }): void;
  get(campaignId: string, refKind: 'npc' | 'location', refId: string): NarrativeRefRow | null;
};

export type RelationshipStateStore = {
  upsert(input: {
    id: string;
    campaignId: string;
    kind: string;
    sourceRefKind: string;
    sourceRefId: string;
    targetRefKind: string;
    targetRefId: string;
    summary: string;
    visibility: Visibility;
    promotion: NarrativePromotion;
    status: 'active' | 'retired' | 'superseded';
    strengthValue?: number | null;
    rankKey?: string | null;
  }): RelationshipStateRow;
  get(id: string): RelationshipStateRow | null;
  listByCampaign(campaignId: string): RelationshipStateRow[];
  updatePromotion(id: string, promotion: NarrativePromotion): void;
  updateStatus(id: string, status: 'active' | 'retired' | 'superseded'): void;
};

export type NarrativeConsequenceStore = {
  create(input: {
    id: string;
    campaignId: string;
    kind: string;
    subjectRefKind?: string | null;
    subjectRefId?: string | null;
    targetRefKind?: string | null;
    targetRefId?: string | null;
    scope: 'scene' | 'session' | 'campaign';
    summary: string;
    detailJson: string;
    visibility: Visibility;
    promotion: NarrativePromotion;
    status: 'active' | 'resolved' | 'superseded' | 'retired';
  }): void;
  get(id: string): NarrativeConsequenceRow | null;
  listByCampaign(campaignId: string): NarrativeConsequenceRow[];
  updatePromotion(id: string, promotion: NarrativePromotion): void;
  updateStatus(id: string, status: 'active' | 'resolved' | 'superseded' | 'retired'): void;
};

export type NarrativeThreadStore = {
  create(input: {
    id: string;
    campaignId: string;
    kind: string;
    title: string;
    subjectRefKind?: string | null;
    subjectRefId?: string | null;
    targetRefKind?: string | null;
    targetRefId?: string | null;
    summary: string;
    visibility: Visibility;
    promotion: NarrativePromotion;
    status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded';
  }): void;
  get(id: string): NarrativeThreadRow | null;
  listByCampaign(campaignId: string): NarrativeThreadRow[];
  update(input: {
    id: string;
    title: string;
    summary: string;
    status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded';
  }): void;
  updatePromotion(id: string, promotion: NarrativePromotion): void;
  updateStatus(
    id: string,
    status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded'
  ): void;
};

export type NarrativeStateServiceInput = {
  campaignId: string;
  definitions?: NarrativeDefinitionsDocument;
  resolver: NarrativeRefResolver;
  refs: NarrativeRefStore;
  relationships: RelationshipStateStore;
  consequences: NarrativeConsequenceStore;
  threads: NarrativeThreadStore;
};
