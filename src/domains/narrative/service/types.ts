import type {
  NarrativeConsequenceRepository,
  NarrativeConsequenceRow
} from '../narrative-consequence-repository.js';
import type { NarrativeRefRepository } from '../narrative-ref-repository.js';
import type {
  NarrativeThreadRepository,
  NarrativeThreadRow
} from '../narrative-thread-repository.js';
import type { NarrativeRefResolver } from '../ref-resolver.js';
import type {
  RelationshipStateRepository,
  RelationshipStateRow
} from '../relationship-state-repository.js';
import type { NarrativeDefinitionsDocument } from '../types.js';

export type NarrativeRef =
  | { kind: 'character'; id: string }
  | { kind: 'npc'; id: string }
  | { kind: 'location'; id: string }
  | { kind: 'campaign'; id: string };

export type NarrativeStateType = 'relationship' | 'consequence' | 'thread';
export type NarrativeTerminalStatus = 'resolved' | 'superseded' | 'retired' | 'closed';

export type NarrativeStateRow = RelationshipStateRow | NarrativeConsequenceRow | NarrativeThreadRow;

/** The campaign's relationship, consequence and thread rows, as `listNarrativeState` returns them. */
export type NarrativeStateSnapshot = {
  relationships: RelationshipStateRow[];
  consequences: NarrativeConsequenceRow[];
  threads: NarrativeThreadRow[];
};

export type NarrativeStateServiceDeps = {
  campaignId: string;
  definitions?: NarrativeDefinitionsDocument;
  resolver: Pick<NarrativeRefResolver, 'assertResolvable'>;
  refs: Pick<NarrativeRefRepository, 'upsert' | 'get'>;
  relationships: Pick<
    RelationshipStateRepository,
    'upsert' | 'get' | 'listByCampaign' | 'updatePromotion' | 'updateStatus'
  >;
  consequences: Pick<
    NarrativeConsequenceRepository,
    'create' | 'get' | 'listByCampaign' | 'updatePromotion' | 'updateStatus'
  >;
  threads: Pick<
    NarrativeThreadRepository,
    'create' | 'get' | 'listByCampaign' | 'update' | 'updatePromotion' | 'updateStatus'
  >;
};
