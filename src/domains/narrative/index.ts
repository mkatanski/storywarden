// Public API of the narrative domain. Code outside src/domains/narrative/ imports only from here.
// It exports the modules, the interfaces, the port and the data types, and the service classes as
// types. Only the modules construct the classes, so no `Sqlite*` class is exported.
export type { NarrativeContextService } from './context-service.js';
export type {
  BuildNarrativeContextInput,
  NarrativeContextPacket,
  NarrativeContextServiceDeps
} from './context-service.js';
export { loadNarrativeDefinitions } from './definition-loader.js';
export { NarrativeCampaignModule } from './narrative-campaign-module.js';
export type {
  NarrativeCampaignModuleDeps,
  NarrativeCampaignScope
} from './narrative-campaign-module.js';
export type {
  CreateNarrativeConsequenceInput,
  NarrativeConsequenceRepository,
  NarrativeConsequenceRow
} from './narrative-consequence-repository.js';
export type {
  FinalizePendingNarrativeInfluencesInput,
  NarrativeInfluenceService,
  NarrativeInfluenceServiceDeps
} from './narrative-influence-service.js';
export { NarrativeModule } from './narrative-module.js';
export type {
  NarrativeRefRepository,
  NarrativeRefRow,
  UpdateNarrativeRefStatusInput,
  UpsertNarrativeRefInput
} from './narrative-ref-repository.js';
export type {
  CreateNarrativeThreadInput,
  NarrativeThreadRepository,
  NarrativeThreadRow,
  UpdateNarrativeThreadInput
} from './narrative-thread-repository.js';
export type {
  EnqueuePendingNarrativeInfluenceInput,
  FinalizablePendingNarrativeInfluenceRow,
  PendingNarrativeInfluenceRepository,
  PendingNarrativeInfluenceRow
} from './pending-narrative-influence-repository.js';
export { NarrativeSessionModule } from './narrative-session-module.js';
export type { NarrativeSessionScope } from './narrative-session-module.js';
export type { NarrativeSystem } from './ports.js';
export type { NarrativeRefResolver, NarrativeRefResolverDeps } from './ref-resolver.js';
export type {
  NarrativePromotion,
  RelationshipStateRepository,
  RelationshipStateRow,
  UpsertRelationshipStateInput
} from './relationship-state-repository.js';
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
