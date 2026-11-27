import type { GameDb } from '#infra/db/database.js';
import { SqliteRulesService, type RulesService } from './rules-service.js';

/** The rules domain at app scope: the rules and compendium index of every pack in one database. */
export class RulesModule {
  readonly rules: RulesService;

  constructor(db: GameDb) {
    this.rules = new SqliteRulesService(db);
  }
}
