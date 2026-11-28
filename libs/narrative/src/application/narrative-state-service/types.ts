import type { NarrativeConsequenceRepository } from '../ports/narrative-consequence.repository';
import type { NarrativeRefRepository } from '../ports/narrative-ref.repository';
import type { NarrativeThreadRepository } from '../ports/narrative-thread.repository';
import type { RelationshipStateRepository } from '../ports/relationship-state.repository';
import type { NarrativeConsequenceRow } from '../../domain/narrative-consequence.types';
import type { NarrativeThreadRow } from '../../domain/narrative-thread.types';
import type { RelationshipStateRow } from '../../domain/relationship-state.types';
import type { NarrativeRefResolver } from '../narrative-ref-resolver';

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

/** The ref resolver and the repositories that `NarrativeStateService` hands to its collaborators. */
export type NarrativeStateServiceDeps = {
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
