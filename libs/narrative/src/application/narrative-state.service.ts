import { Injectable } from '@nestjs/common';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { NarrativeConsequenceRow } from '../domain/narrative-consequence.types';
import type { NarrativeRefRow } from '../domain/narrative-ref.types';
import type { NarrativeThreadRow } from '../domain/narrative-thread.types';
import type { RelationshipStateRow } from '../domain/relationship-state.types';
import { NarrativeConsequenceRepository } from './ports/narrative-consequence.repository';
import { NarrativeRefRepository } from './ports/narrative-ref.repository';
import { NarrativeSystemSource } from './ports/narrative-system-source.port';
import { NarrativeThreadRepository } from './ports/narrative-thread.repository';
import { RelationshipStateRepository } from './ports/relationship-state.repository';
import { NarrativeRefResolver } from './narrative-ref-resolver';
import {
  NarrativeConsequences,
  type NarrativeConsequenceInput
} from './narrative-state-service/consequences';
import { NarrativeKindCatalogs } from './narrative-state-service/kind-definitions';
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
import type { NarrativeStateRow, NarrativeStateSnapshot } from './narrative-state-service/types';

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
  NarrativeStateSnapshot
} from './narrative-state-service/types';

/**
 * The narrative state of every campaign: typed refs plus relationship, consequence and thread
 * state, changed only through semantic mutations and checked against the kinds the campaign's
 * pinned module defines. Each concern is a collaborator in `./narrative-state-service/`; this class
 * builds them once, with one kind catalog per pin, and delegates each method to one of them.
 */
@Injectable()
export class NarrativeStateService {
  private readonly refs: NarrativeRefs;
  private readonly relationships: RelationshipStates;
  private readonly consequences: NarrativeConsequences;
  private readonly threads: NarrativeThreads;
  private readonly lifecycle: NarrativeLifecycle;
  private readonly records: NarrativeStateRecords;

  // Nest injects each collaborator by type, so they come one by one; the internals share them.
  constructor(
    refs: NarrativeRefRepository,
    relationships: RelationshipStateRepository,
    consequences: NarrativeConsequenceRepository,
    threads: NarrativeThreadRepository,
    resolver: NarrativeRefResolver,
    systems: NarrativeSystemSource
  ) {
    const kinds = new NarrativeKindCatalogs(systems);

    this.records = new NarrativeStateRecords({ relationships, consequences, threads });
    this.refs = new NarrativeRefs(refs);
    this.relationships = new RelationshipStates({ resolver, relationships, kinds });
    this.consequences = new NarrativeConsequences({ resolver, consequences, kinds });
    this.threads = new NarrativeThreads({ resolver, threads, kinds, records: this.records });
    this.lifecycle = new NarrativeLifecycle({
      relationships,
      consequences,
      threads,
      records: this.records
    });
  }

  registerNarrativeRef(
    campaign: CampaignContext,
    inputRef: RegisterNarrativeRefInput
  ): NarrativeRefRow {
    return this.refs.register(campaign, inputRef);
  }

  upsertRelationshipState(
    campaign: CampaignContext,
    relationship: RelationshipStateInput
  ): RelationshipStateRow {
    return this.relationships.upsert(campaign, relationship);
  }

  recordNarrativeConsequence(
    campaign: CampaignContext,
    consequence: NarrativeConsequenceInput
  ): NarrativeConsequenceRow {
    return this.consequences.record(campaign, consequence);
  }

  advanceNarrativeThread(
    campaign: CampaignContext,
    thread: NarrativeThreadInput
  ): NarrativeThreadRow {
    return this.threads.advance(campaign, thread);
  }

  promoteNarrativeState(
    campaign: CampaignContext,
    promotionInput: PromoteNarrativeStateInput
  ): NarrativeStateRow {
    return this.lifecycle.promote(campaign, promotionInput);
  }

  resolveNarrativeState(
    campaign: CampaignContext,
    resolveInput: ResolveNarrativeStateInput
  ): NarrativeStateResolution {
    return this.lifecycle.resolve(campaign, resolveInput);
  }

  listNarrativeState(campaign: CampaignContext): NarrativeStateSnapshot {
    return this.records.list(campaign);
  }
}
