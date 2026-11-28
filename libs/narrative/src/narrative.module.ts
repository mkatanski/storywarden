import { Module } from '@nestjs/common';
import { AuditModule } from '@storywarden/audit';
import { CampaignsModule } from '@storywarden/campaigns';
import { CharactersModule } from '@storywarden/characters';
import { AdvanceNarrativeThreadHandler } from './application/commands/advance-narrative-thread.handler';
import { DiscardNarrativeInfluencesHandler } from './application/commands/discard-narrative-influences.handler';
import { DrainNarrativeInfluencesHandler } from './application/commands/drain-narrative-influences.handler';
import { FinalizeNarrativeInfluencesHandler } from './application/commands/finalize-narrative-influences.handler';
import { PromoteNarrativeStateHandler } from './application/commands/promote-narrative-state.handler';
import { RecordNarrativeConsequenceHandler } from './application/commands/record-narrative-consequence.handler';
import { RecordNarrativeInfluenceHandler } from './application/commands/record-narrative-influence.handler';
import { RegisterNarrativeRefHandler } from './application/commands/register-narrative-ref.handler';
import { ResolveNarrativeStateHandler } from './application/commands/resolve-narrative-state.handler';
import { UpsertRelationshipStateHandler } from './application/commands/upsert-relationship-state.handler';
import { NarrativeInfluenceService } from './application/narrative-influence.service';
import { NarrativeKindCatalogs } from './application/narrative-kind-catalogs';
import { NarrativeRefResolver } from './application/narrative-ref-resolver';
import { NarrativeStateStore } from './application/narrative-state-store';
import { NarrativeConsequenceRepository } from './application/ports/narrative-consequence.repository';
import { NarrativeRefRepository } from './application/ports/narrative-ref.repository';
import { NarrativeThreadRepository } from './application/ports/narrative-thread.repository';
import { PendingNarrativeInfluenceRepository } from './application/ports/pending-narrative-influence.repository';
import { RelationshipStateRepository } from './application/ports/relationship-state.repository';
import { GetNarrativeContextHandler } from './application/queries/get-narrative-context.handler';
import { ListNarrativeStateHandler } from './application/queries/list-narrative-state.handler';
import { DrizzleNarrativeConsequenceRepository } from './infrastructure/persistence/drizzle-narrative-consequence.repository';
import { DrizzleNarrativeRefRepository } from './infrastructure/persistence/drizzle-narrative-ref.repository';
import { DrizzleNarrativeThreadRepository } from './infrastructure/persistence/drizzle-narrative-thread.repository';
import { DrizzlePendingNarrativeInfluenceRepository } from './infrastructure/persistence/drizzle-pending-narrative-influence.repository';
import { DrizzleRelationshipStateRepository } from './infrastructure/persistence/drizzle-relationship-state.repository';
import { NarrativeInfluenceTools } from './presenters/mcp/narrative-influence.tools';
import { NarrativeStateTools } from './presenters/mcp/narrative-state.tools';

/**
 * The narrative context: the narrative refs, relationships, consequences and threads of every
 * campaign, checked against the narrative definitions of its pinned module, the bounded narrative
 * context of the GM packet, and the narrative influences of every session's turns, recorded as
 * owner-audit explanations; and the narrative tools. Each change is a command and each read a
 * query, whose handlers the buses of the root module's `CqrsModule` find here; the refs and states
 * are aggregates that guard their lifecycle. Play's turn flow finalizes and discards the pending
 * influences of its turn, and its live session drains those a crash left, through their commands.
 * It injects one port another context implements, which the application binds:
 * `NarrativeSystemSource` (game-systems).
 */
@Module({
  // Changes are logged in the event log and influences stored as explanations; a ref resolves
  // against the campaign itself and its characters.
  imports: [AuditModule, CampaignsModule, CharactersModule],
  providers: [
    { provide: NarrativeRefRepository, useClass: DrizzleNarrativeRefRepository },
    { provide: RelationshipStateRepository, useClass: DrizzleRelationshipStateRepository },
    { provide: NarrativeConsequenceRepository, useClass: DrizzleNarrativeConsequenceRepository },
    { provide: NarrativeThreadRepository, useClass: DrizzleNarrativeThreadRepository },
    {
      provide: PendingNarrativeInfluenceRepository,
      useClass: DrizzlePendingNarrativeInfluenceRepository
    },
    NarrativeRefResolver,
    NarrativeKindCatalogs,
    NarrativeStateStore,
    NarrativeInfluenceService,
    RegisterNarrativeRefHandler,
    UpsertRelationshipStateHandler,
    RecordNarrativeConsequenceHandler,
    AdvanceNarrativeThreadHandler,
    PromoteNarrativeStateHandler,
    ResolveNarrativeStateHandler,
    RecordNarrativeInfluenceHandler,
    FinalizeNarrativeInfluencesHandler,
    DrainNarrativeInfluencesHandler,
    DiscardNarrativeInfluencesHandler,
    ListNarrativeStateHandler,
    GetNarrativeContextHandler,
    NarrativeStateTools,
    NarrativeInfluenceTools
  ],
  exports: [
    NarrativeRefRepository,
    RelationshipStateRepository,
    NarrativeConsequenceRepository,
    NarrativeThreadRepository,
    PendingNarrativeInfluenceRepository,
    NarrativeStateTools,
    NarrativeInfluenceTools
  ]
})
export class NarrativeModule {}
