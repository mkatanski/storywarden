import { Module } from '@nestjs/common';
import { RulesRepository } from './application/ports/rules.repository';
import { SqliteRulesRepository } from './infrastructure/persistence/sqlite-rules.repository';

/**
 * The rules context: the rules and compendium index of every pack, on the connection
 * `DatabaseModule` provides.
 */
@Module({
  providers: [{ provide: RulesRepository, useClass: SqliteRulesRepository }],
  exports: [RulesRepository]
})
export class RulesModule {}
