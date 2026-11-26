import {
  recordNarrativeConsequence,
  type ConsequenceDeps,
  type NarrativeConsequenceInput
} from './service/consequences.js';
import { createNarrativeKindCatalog } from './service/kind-definitions.js';
import {
  promoteNarrativeState,
  resolveNarrativeState,
  type PromoteNarrativeStateInput,
  type ResolveNarrativeStateInput
} from './service/lifecycle.js';
import {
  registerNarrativeRef,
  type NarrativeRefDeps,
  type RegisterNarrativeRefInput
} from './service/refs.js';
import {
  upsertRelationshipState,
  type RelationshipDeps,
  type RelationshipStateInput
} from './service/relationships.js';
import { listNarrativeState, type StateRecordDeps } from './service/state-records.js';
import {
  advanceNarrativeThread,
  type NarrativeThreadInput,
  type ThreadDeps
} from './service/threads.js';
import type { NarrativeStateServiceInput } from './service/types.js';

export type { NarrativeRef } from './service/types.js';

/**
 * Narrative state for one campaign: typed refs plus relationship, consequence and thread state,
 * changed only through semantic mutations. Each concern lives in `./service/`; this factory
 * builds each concern's dependencies once and wires the methods to them.
 */
export function createNarrativeStateService(input: NarrativeStateServiceInput) {
  const kinds = createNarrativeKindCatalog(input.definitions);
  const refDeps: NarrativeRefDeps = { campaignId: input.campaignId, refs: input.refs };
  const stateRecords: StateRecordDeps = {
    campaignId: input.campaignId,
    relationships: input.relationships,
    consequences: input.consequences,
    threads: input.threads
  };
  const relationshipDeps: RelationshipDeps = {
    campaignId: input.campaignId,
    resolver: input.resolver,
    relationships: input.relationships,
    relationshipDefinition: kinds.relationshipDefinition
  };
  const consequenceDeps: ConsequenceDeps = {
    campaignId: input.campaignId,
    resolver: input.resolver,
    consequences: input.consequences,
    consequenceDefinition: kinds.consequenceDefinition,
    detailSchemaValidators: kinds.detailSchemaValidators
  };
  const threadDeps: ThreadDeps = {
    ...stateRecords,
    resolver: input.resolver,
    threadDefinition: kinds.threadDefinition
  };

  return {
    registerNarrativeRef(inputRef: RegisterNarrativeRefInput) {
      return registerNarrativeRef(refDeps, inputRef);
    },
    upsertRelationshipState(relationship: RelationshipStateInput) {
      return upsertRelationshipState(relationshipDeps, relationship);
    },
    recordNarrativeConsequence(consequence: NarrativeConsequenceInput) {
      return recordNarrativeConsequence(consequenceDeps, consequence);
    },
    advanceNarrativeThread(thread: NarrativeThreadInput) {
      return advanceNarrativeThread(threadDeps, thread);
    },
    promoteNarrativeState(promotionInput: PromoteNarrativeStateInput) {
      return promoteNarrativeState(stateRecords, promotionInput);
    },
    resolveNarrativeState(resolveInput: ResolveNarrativeStateInput) {
      return resolveNarrativeState(stateRecords, resolveInput);
    },
    listNarrativeState() {
      return listNarrativeState(stateRecords);
    }
  };
}
