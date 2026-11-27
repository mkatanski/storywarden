// Public API of the narrative domain. Code outside src/domains/narrative/ imports only from here.
// It exports the interfaces, the service classes as types and the data types, next to the
// `createX` migration wrappers. The `Sqlite*` classes are not exported.
export { createNarrativeContextService } from './context-service.js';
export type {
  BuildNarrativeContextInput,
  NarrativeContextPacket,
  NarrativeContextService,
  NarrativeContextServiceDeps
} from './context-service.js';
export { loadNarrativeDefinitions } from './definition-loader.js';
export { createNarrativeConsequenceRepository } from './narrative-consequence-repository.js';
export type {
  CreateNarrativeConsequenceInput,
  NarrativeConsequenceRepository,
  NarrativeConsequenceRow
} from './narrative-consequence-repository.js';
export { createNarrativeRefRepository } from './narrative-ref-repository.js';
export type {
  NarrativeRefRepository,
  NarrativeRefRow,
  UpdateNarrativeRefStatusInput,
  UpsertNarrativeRefInput
} from './narrative-ref-repository.js';
export { createNarrativeThreadRepository } from './narrative-thread-repository.js';
export type {
  CreateNarrativeThreadInput,
  NarrativeThreadRepository,
  NarrativeThreadRow,
  UpdateNarrativeThreadInput
} from './narrative-thread-repository.js';
export { createPendingNarrativeInfluenceRepository } from './pending-narrative-influence-repository.js';
export type {
  EnqueuePendingNarrativeInfluenceInput,
  FinalizablePendingNarrativeInfluenceRow,
  PendingNarrativeInfluenceRepository,
  PendingNarrativeInfluenceRow
} from './pending-narrative-influence-repository.js';
export { createNarrativeRefResolver } from './ref-resolver.js';
export type { NarrativeRefResolver, NarrativeRefResolverDeps } from './ref-resolver.js';
export { createRelationshipStateRepository } from './relationship-state-repository.js';
export type {
  NarrativePromotion,
  RelationshipStateRepository,
  RelationshipStateRow,
  UpsertRelationshipStateInput
} from './relationship-state-repository.js';
export { createNarrativeStateService } from './service.js';
export type {
  NarrativeConsequenceInput,
  NarrativeRef,
  NarrativeStateResolution,
  NarrativeStateRow,
  NarrativeStateService,
  NarrativeStateServiceDeps,
  NarrativeStateSnapshot,
  NarrativeThreadInput,
  PromoteNarrativeStateInput,
  RegisterNarrativeRefInput,
  RelationshipStateInput,
  ResolveNarrativeStateInput
} from './service.js';
export { narrativeRefKindSchema } from './types.js';
export type { NarrativeDefinitionsDocument } from './types.js';
