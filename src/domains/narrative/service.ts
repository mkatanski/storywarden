import type { NarrativeConsequenceRow } from './narrative-consequence-repository.js';
import type { NarrativeRefRow } from './narrative-ref-repository.js';
import type { NarrativeThreadRow } from './narrative-thread-repository.js';
import type { RelationshipStateRow } from './relationship-state-repository.js';
import { NarrativeConsequences, type NarrativeConsequenceInput } from './service/consequences.js';
import { NarrativeKindCatalog } from './service/kind-definitions.js';
import {
  NarrativeLifecycle,
  type NarrativeStateResolution,
  type PromoteNarrativeStateInput,
  type ResolveNarrativeStateInput
} from './service/lifecycle.js';
import { NarrativeRefs, type RegisterNarrativeRefInput } from './service/refs.js';
import { RelationshipStates, type RelationshipStateInput } from './service/relationships.js';
import { NarrativeStateRecords } from './service/state-records.js';
import { NarrativeThreads, type NarrativeThreadInput } from './service/threads.js';
import type {
  NarrativeStateRow,
  NarrativeStateServiceDeps,
  NarrativeStateSnapshot
} from './service/types.js';

export type { NarrativeConsequenceInput } from './service/consequences.js';
export type {
  NarrativeStateResolution,
  PromoteNarrativeStateInput,
  ResolveNarrativeStateInput
} from './service/lifecycle.js';
export type { RegisterNarrativeRefInput } from './service/refs.js';
export type { RelationshipStateInput } from './service/relationships.js';
export type { NarrativeThreadInput } from './service/threads.js';
export type {
  NarrativeRef,
  NarrativeStateRow,
  NarrativeStateServiceDeps,
  NarrativeStateSnapshot
} from './service/types.js';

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

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createNarrativeStateService(
  deps: NarrativeStateServiceDeps
): NarrativeStateService {
  return new NarrativeStateService(deps);
}
