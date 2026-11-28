import { Module } from '@nestjs/common';
import { AuditModule } from '@storywarden/audit';
import { IndexRulesPackHandler } from './application/commands/index-rules-pack.handler';
import { LookUpRulesHandler } from './application/commands/look-up-rules.handler';
import { RulesRepository } from './application/ports/rules.repository';
import { GetCompendiumEntryHandler } from './application/queries/get-compendium-entry.handler';
import { GetCompendiumRecordsHandler } from './application/queries/get-compendium-records.handler';
import { GetPlayBundleHandler } from './application/queries/get-play-bundle.handler';
import { GetRelatedRecordsHandler } from './application/queries/get-related-records.handler';
import { SearchRulesHandler } from './application/queries/search-rules.handler';
import { DrizzleRulesRepository } from './infrastructure/persistence/drizzle-rules.repository';
import { RulesTools } from './presenters/mcp/rules.tools';

/**
 * The rules context: the rules and compendium index of every pack, on the Drizzle client
 * `DatabaseModule` provides, and the rules tools. Indexing a pack and looking rules up are
 * commands, the compendium lookups and the rules search of the GM's context queries, whose
 * handlers the buses of the root module's `CqrsModule` find here; each reads the pack of the
 * campaign's pinned module. It injects the
 * `RulesSystemSource` port, which game-systems implements and the application binds.
 */
@Module({
  // A rules lookup is logged to the event log.
  imports: [AuditModule],
  providers: [
    { provide: RulesRepository, useClass: DrizzleRulesRepository },
    IndexRulesPackHandler,
    LookUpRulesHandler,
    GetCompendiumEntryHandler,
    GetCompendiumRecordsHandler,
    GetRelatedRecordsHandler,
    GetPlayBundleHandler,
    SearchRulesHandler,
    RulesTools
  ],
  exports: [RulesRepository, RulesTools]
})
export class RulesModule {}
