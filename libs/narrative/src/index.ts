// Public API of the narrative library. Code outside libs/narrative/ imports only from here.
// It exports the module, its ports (as values: they are injection tokens), the commands and the
// queries other projects dispatch, the data types, and the tool classes, providers of the module
// that play registers. Only the module binds the
// adapters, so no `Drizzle*` class is exported; specs import them from the `testing` entry point.
export { NarrativeModule } from './narrative.module';
export { NarrativeConsequenceRepository } from './application/ports/narrative-consequence.repository';
export { NarrativeRefRepository } from './application/ports/narrative-ref.repository';
export {
  NarrativeSystemSource,
  type NarrativeSystem
} from './application/ports/narrative-system-source.port';
export { NarrativeThreadRepository } from './application/ports/narrative-thread.repository';
export {
  PendingNarrativeInfluenceRepository,
  type EnqueuePendingNarrativeInfluenceInput
} from './application/ports/pending-narrative-influence.repository';
export {
  RelationshipStateRepository,
  type RelationshipNaturalKey
} from './application/ports/relationship-state.repository';
export { DiscardNarrativeInfluencesCommand } from './application/commands/discard-narrative-influences.command';
export { DrainNarrativeInfluencesCommand } from './application/commands/drain-narrative-influences.command';
export { FinalizeNarrativeInfluencesCommand } from './application/commands/finalize-narrative-influences.command';
export { RegisterNarrativeRefCommand } from './application/commands/register-narrative-ref.command';
export { GetNarrativeContextQuery } from './application/queries/get-narrative-context.query';
export { ListNarrativeStateQuery } from './application/queries/list-narrative-state.query';
export type { FinalizePendingNarrativeInfluencesInput } from './application/narrative-influence.service';
export type {
  BuildNarrativeContextInput,
  NarrativeContextPacket
} from './domain/read-models/narrative-context.read-model';
export type {
  NarrativeConsequenceInput,
  NarrativeRef,
  NarrativeStateResolution,
  NarrativeStateRow,
  NarrativeStateSnapshot,
  NarrativeThreadInput,
  PromoteNarrativeStateInput,
  RegisterNarrativeRefInput,
  RelationshipStateInput,
  ResolveNarrativeStateInput
} from './domain/narrative-state.types';
export type { NarrativeConsequenceRow } from './domain/narrative-consequence.types';
export type { NarrativeRefRow } from './domain/narrative-ref.types';
export type { NarrativeThreadRow } from './domain/narrative-thread.types';
export type {
  FinalizablePendingNarrativeInfluenceRow,
  PendingNarrativeInfluenceRow
} from './domain/pending-narrative-influence.types';
export type { NarrativePromotion, RelationshipStateRow } from './domain/relationship-state.types';
export { loadNarrativeDefinitions } from './infrastructure/narrative-definitions.loader';
export { narrativeRefKindSchema } from './domain/narrative.types';
export type { NarrativeDefinitionsDocument } from './domain/narrative.types';
export { NarrativeInfluenceTools } from './presenters/mcp/narrative-influence.tools';
export { NarrativeStateTools } from './presenters/mcp/narrative-state.tools';
