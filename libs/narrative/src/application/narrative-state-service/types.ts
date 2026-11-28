import type {
  NarrativeConsequenceRepository,
  NarrativeConsequenceRow
} from '../../infrastructure/persistence/sqlite-narrative-consequence.repository';
import type { NarrativeRefRepository } from '../../infrastructure/persistence/sqlite-narrative-ref.repository';
import type {
  NarrativeThreadRepository,
  NarrativeThreadRow
} from '../../infrastructure/persistence/sqlite-narrative-thread.repository';
import type { NarrativeRefResolver } from '../narrative-ref-resolver';
import type {
  RelationshipStateRepository,
  RelationshipStateRow
} from '../../infrastructure/persistence/sqlite-relationship-state.repository';
import type { NarrativeDefinitionsDocument } from '../../domain/narrative.types';

export type { NarrativeRef } from '../../domain/narrative.types';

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
