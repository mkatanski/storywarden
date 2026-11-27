// Public API of the narrative domain. Code outside src/domains/narrative/ imports only from here.
// It exports the interfaces and the data types. Until SW-66 adds the narrative modules, it also
// exports as values the classes that src/composition/ constructs, the `Sqlite*` repositories
// included.
export { NarrativeContextService } from './context-service.js';
export type {
  BuildNarrativeContextInput,
  NarrativeContextPacket,
  NarrativeContextServiceDeps
} from './context-service.js';
export { loadNarrativeDefinitions } from './definition-loader.js';
export { SqliteNarrativeConsequenceRepository } from './narrative-consequence-repository.js';
export type {
  CreateNarrativeConsequenceInput,
  NarrativeConsequenceRepository,
  NarrativeConsequenceRow
} from './narrative-consequence-repository.js';
export { SqliteNarrativeRefRepository } from './narrative-ref-repository.js';
export type {
  NarrativeRefRepository,
  NarrativeRefRow,
  UpdateNarrativeRefStatusInput,
  UpsertNarrativeRefInput
} from './narrative-ref-repository.js';
export { SqliteNarrativeThreadRepository } from './narrative-thread-repository.js';
export type {
  CreateNarrativeThreadInput,
  NarrativeThreadRepository,
  NarrativeThreadRow,
  UpdateNarrativeThreadInput
} from './narrative-thread-repository.js';
export { SqlitePendingNarrativeInfluenceRepository } from './pending-narrative-influence-repository.js';
export type {
  EnqueuePendingNarrativeInfluenceInput,
  FinalizablePendingNarrativeInfluenceRow,
  PendingNarrativeInfluenceRepository,
  PendingNarrativeInfluenceRow
} from './pending-narrative-influence-repository.js';
export { NarrativeRefResolver } from './ref-resolver.js';
export type { NarrativeRefResolverDeps } from './ref-resolver.js';
export { SqliteRelationshipStateRepository } from './relationship-state-repository.js';
export type {
  NarrativePromotion,
  RelationshipStateRepository,
  RelationshipStateRow,
  UpsertRelationshipStateInput
} from './relationship-state-repository.js';
export { NarrativeStateService } from './service.js';
export type {
  NarrativeConsequenceInput,
  NarrativeRef,
  NarrativeStateResolution,
  NarrativeStateRow,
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
