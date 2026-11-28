import type { NarrativeConsequenceRow } from '../infrastructure/persistence/sqlite-narrative-consequence.repository';
import type { NarrativeRefRow } from '../infrastructure/persistence/sqlite-narrative-ref.repository';
import type { NarrativeThreadRow } from '../infrastructure/persistence/sqlite-narrative-thread.repository';
import type { RelationshipStateRow } from '../infrastructure/persistence/sqlite-relationship-state.repository';
import {
  NarrativeConsequences,
  type NarrativeConsequenceInput
} from './narrative-state-service/consequences';
import { NarrativeKindCatalog } from './narrative-state-service/kind-definitions';
import {
  NarrativeLifecycle,
  type NarrativeStateResolution,
  type PromoteNarrativeStateInput,
  type ResolveNarrativeStateInput
} from './narrative-state-service/lifecycle';
import { NarrativeRefs, type RegisterNarrativeRefInput } from './narrative-state-service/refs';
import {
  RelationshipStates,
  type RelationshipStateInput
} from './narrative-state-service/relationships';
import { NarrativeStateRecords } from './narrative-state-service/state-records';
import { NarrativeThreads, type NarrativeThreadInput } from './narrative-state-service/threads';
import type {
  NarrativeStateRow,
  NarrativeStateServiceDeps,
  NarrativeStateSnapshot
} from './narrative-state-service/types';

export type { NarrativeConsequenceInput } from './narrative-state-service/consequences';
export type {
  NarrativeStateResolution,
  PromoteNarrativeStateInput,
  ResolveNarrativeStateInput
} from './narrative-state-service/lifecycle';
export type { RegisterNarrativeRefInput } from './narrative-state-service/refs';
export type { RelationshipStateInput } from './narrative-state-service/relationships';
export type { NarrativeThreadInput } from './narrative-state-service/threads';
export type {
  NarrativeRef,
  NarrativeStateRow,
  NarrativeStateServiceDeps,
  NarrativeStateSnapshot
} from './narrative-state-service/types';

/**
 * Narrative state for one campaign: typed refs plus relationship, consequence and thread state,
 * changed only through semantic mutations. Each concern is a collaborator in `./service/`; this
 * class builds them once, with one kind catalog, and delegates each method to one of them.
 */
export class NarrativeStateService {
  private readonly refs: NarrativeRefs;
  private readonly relationships: RelationshipStates;
  private readonly consequences: NarrativeConsequences;
  private readonly threads: NarrativeThreads;
  private readonly lifecycle: NarrativeLifecycle;
  private readonly records: NarrativeStateRecords;

  constructor(deps: NarrativeStateServiceDeps) {
    const { campaignId, resolver } = deps;
    const kinds = new NarrativeKindCatalog(deps.definitions);

    this.records = new NarrativeStateRecords({
      campaignId,
      relationships: deps.relationships,
      consequences: deps.consequences,
      threads: deps.threads
    });
    this.refs = new NarrativeRefs(campaignId, deps.refs);
    this.relationships = new RelationshipStates({
      campaignId,
      resolver,
      relationships: deps.relationships,
      kinds
    });
    this.consequences = new NarrativeConsequences({
      campaignId,
      resolver,
      consequences: deps.consequences,
      kinds
    });
    this.threads = new NarrativeThreads({
      campaignId,
      resolver,
      threads: deps.threads,
      kinds,
      records: this.records
    });
    this.lifecycle = new NarrativeLifecycle({
      relationships: deps.relationships,
      consequences: deps.consequences,
      threads: deps.threads,
      records: this.records
    });
  }

  registerNarrativeRef(inputRef: RegisterNarrativeRefInput): NarrativeRefRow {
    return this.refs.register(inputRef);
  }

  upsertRelationshipState(relationship: RelationshipStateInput): RelationshipStateRow {
    return this.relationships.upsert(relationship);
  }

  recordNarrativeConsequence(consequence: NarrativeConsequenceInput): NarrativeConsequenceRow {
    return this.consequences.record(consequence);
  }

  advanceNarrativeThread(thread: NarrativeThreadInput): NarrativeThreadRow {
    return this.threads.advance(thread);
  }

  promoteNarrativeState(promotionInput: PromoteNarrativeStateInput): NarrativeStateRow {
    return this.lifecycle.promote(promotionInput);
  }

  resolveNarrativeState(resolveInput: ResolveNarrativeStateInput): NarrativeStateResolution {
    return this.lifecycle.resolve(resolveInput);
  }

  listNarrativeState(): NarrativeStateSnapshot {
    return this.records.list();
  }
}
