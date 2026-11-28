import { Module } from '@nestjs/common';
import { AuditModule } from '@storywarden/audit';
import { CampaignsModule } from '@storywarden/campaigns';
import { CharactersModule } from '@storywarden/characters';
import { NarrativeContextService } from './application/narrative-context.service';
import { NarrativeInfluenceService } from './application/narrative-influence.service';
import { NarrativeRefResolver } from './application/narrative-ref-resolver';
import { NarrativeStateService } from './application/narrative-state.service';
import { NarrativeConsequenceRepository } from './application/ports/narrative-consequence.repository';
import { NarrativeRefRepository } from './application/ports/narrative-ref.repository';
import { NarrativeThreadRepository } from './application/ports/narrative-thread.repository';
import { PendingNarrativeInfluenceRepository } from './application/ports/pending-narrative-influence.repository';
import { RelationshipStateRepository } from './application/ports/relationship-state.repository';
import { SqliteNarrativeConsequenceRepository } from './infrastructure/persistence/sqlite-narrative-consequence.repository';
import { SqliteNarrativeRefRepository } from './infrastructure/persistence/sqlite-narrative-ref.repository';
import { SqliteNarrativeThreadRepository } from './infrastructure/persistence/sqlite-narrative-thread.repository';
import { SqlitePendingNarrativeInfluenceRepository } from './infrastructure/persistence/sqlite-pending-narrative-influence.repository';
import { SqliteRelationshipStateRepository } from './infrastructure/persistence/sqlite-relationship-state.repository';
import { NarrativeInfluenceTools } from './presenters/mcp/narrative-influence.tools';
import { NarrativeStateTools } from './presenters/mcp/narrative-state.tools';

/**
 * The narrative context: the narrative refs, relationships, consequences and threads of every
 * campaign, checked against the narrative definitions of its pinned module, the bounded narrative
 * context of the GM packet, and the narrative influences of every session's turns, recorded as
 * owner-audit explanations; and the narrative tools. Its services are singletons that take the
 * campaign or session of each call. It injects one port another context implements, which the application binds:
 * `NarrativeSystemSource` (game-systems).
 */
@Module({
  // Influences are recorded in the event log and as explanations; a ref resolves against the
  // campaign itself and its characters.
  imports: [AuditModule, CampaignsModule, CharactersModule],
  providers: [
    { provide: NarrativeRefRepository, useClass: SqliteNarrativeRefRepository },
    { provide: RelationshipStateRepository, useClass: SqliteRelationshipStateRepository },
    { provide: NarrativeConsequenceRepository, useClass: SqliteNarrativeConsequenceRepository },
    { provide: NarrativeThreadRepository, useClass: SqliteNarrativeThreadRepository },
    {
      provide: PendingNarrativeInfluenceRepository,
      useClass: SqlitePendingNarrativeInfluenceRepository
    },
    NarrativeRefResolver,
    NarrativeStateService,
    NarrativeContextService,
    NarrativeInfluenceService,
    NarrativeStateTools,
    NarrativeInfluenceTools
  ],
  exports: [
    NarrativeRefRepository,
    RelationshipStateRepository,
    NarrativeConsequenceRepository,
    NarrativeThreadRepository,
    PendingNarrativeInfluenceRepository,
    NarrativeStateService,
    NarrativeContextService,
    NarrativeInfluenceService,
    NarrativeStateTools,
    NarrativeInfluenceTools
  ]
})
export class NarrativeModule {}
