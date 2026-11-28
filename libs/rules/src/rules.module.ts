import type { GameDb } from '@storywarden/core/database';
import {
  SqliteRulesService,
  type RulesService
} from './infrastructure/persistence/sqlite-rules.repository';

/** The rules domain at app scope: the rules and compendium index of every pack in one database. */
export class RulesModule {
  readonly rules: RulesService;

  constructor(db: GameDb) {
    this.rules = new SqliteRulesService(db);
  }
}
