import type { GameDb } from '@storywarden/core/database';
import {
  SqliteEventLog,
  type EventLog
} from './infrastructure/persistence/sqlite-event-log.repository';
import {
  SqliteExplanationRepository,
  type ExplanationRepository
} from './infrastructure/persistence/sqlite-explanation.repository';
import {
  SqliteTurnRepository,
  type TurnRepository
} from './infrastructure/persistence/sqlite-turn.repository';

/**
 * The audit domain at app scope: the event log, the turns and the turn explanations of every
 * session in one database. The constructor parameters are the module's imports, the `new` calls
 * are its providers, and the public fields are its exports, typed as interfaces.
 */
export class AuditModule {
  readonly eventLog: EventLog;
  readonly turns: TurnRepository;
  readonly explanations: ExplanationRepository;

  constructor(db: GameDb) {
    this.eventLog = new SqliteEventLog(db);
    this.turns = new SqliteTurnRepository(db);
    this.explanations = new SqliteExplanationRepository(db);
  }
}
