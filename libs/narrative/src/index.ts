// Public API of the narrative library. Code outside libs/narrative/ imports only from here.
// It exports the modules, the interfaces, the port and the data types, the service classes as
// types, and the tool classes that play's tools module builds. Only the modules construct the other
// classes, so no `Sqlite*` class is exported; specs import them from the `testing` entry point.
export type { NarrativeContextService } from './application/narrative-context.service';
export type {
  BuildNarrativeContextInput,
  NarrativeContextPacket,
  NarrativeContextServiceDeps
} from './application/narrative-context.service';
export { loadNarrativeDefinitions } from './infrastructure/narrative-definitions.loader';
export { NarrativeCampaignModule } from './narrative-campaign.module';
export type {
  NarrativeCampaignModuleDeps,
  NarrativeCampaignScope
} from './narrative-campaign.module';
export type {
  CreateNarrativeConsequenceInput,
  NarrativeConsequenceRepository,
  NarrativeConsequenceRow
} from './infrastructure/persistence/sqlite-narrative-consequence.repository';
export type {
  FinalizePendingNarrativeInfluencesInput,
  NarrativeInfluenceService,
  NarrativeInfluenceServiceDeps
} from './application/narrative-influence.service';
export { NarrativeModule } from './narrative.module';
export type {
  NarrativeRefRepository,
  NarrativeRefRow,
  UpdateNarrativeRefStatusInput,
  UpsertNarrativeRefInput
} from './infrastructure/persistence/sqlite-narrative-ref.repository';
export type {
  CreateNarrativeThreadInput,
  NarrativeThreadRepository,
  NarrativeThreadRow,
  UpdateNarrativeThreadInput
} from './infrastructure/persistence/sqlite-narrative-thread.repository';
export type {
  EnqueuePendingNarrativeInfluenceInput,
  FinalizablePendingNarrativeInfluenceRow,
  PendingNarrativeInfluenceRepository,
  PendingNarrativeInfluenceRow
} from './infrastructure/persistence/sqlite-pending-narrative-influence.repository';
export { NarrativeSessionModule } from './narrative-session.module';
export type { NarrativeSessionModuleDeps, NarrativeSessionScope } from './narrative-session.module';
export type { NarrativeSystem } from './application/ports/narrative-system-source.port';
export type {
  NarrativeRefResolver,
  NarrativeRefResolverDeps
} from './application/narrative-ref-resolver';
export type {
  NarrativePromotion,
  RelationshipStateRepository,
  RelationshipStateRow,
  UpsertRelationshipStateInput
} from './infrastructure/persistence/sqlite-relationship-state.repository';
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
} from './application/narrative-state.service';
export { narrativeRefKindSchema } from './domain/narrative.types';
export type { NarrativeDefinitionsDocument } from './domain/narrative.types';
export { NarrativeInfluenceTools } from './presenters/mcp/narrative-influence.tools';
export { NarrativeStateTools } from './presenters/mcp/narrative-state.tools';
