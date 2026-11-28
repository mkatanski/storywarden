import { Module } from '@nestjs/common';
import { AuditModule } from '@storywarden/audit';
import { RulesRepository } from './application/ports/rules.repository';
import { DrizzleRulesRepository } from './infrastructure/persistence/drizzle-rules.repository';
import { RulesTools } from './presenters/mcp/rules.tools';

/**
 * The rules context: the rules and compendium index of every pack, on the Drizzle client
 * `DatabaseModule` provides, and the rules tools. It injects the `RulesSystemSource` port, which
 * game-systems implements and the application binds.
 */
@Module({
  // The rules tools log every rules lookup to the event log.
  imports: [AuditModule],
  providers: [{ provide: RulesRepository, useClass: DrizzleRulesRepository }, RulesTools],
  exports: [RulesRepository, RulesTools]
})
export class RulesModule {}
