import type { GameDb } from '@storywarden/core/database';
import {
  SqliteCadenceStateRepository,
  type CadenceStateRepository
} from './infrastructure/persistence/sqlite-combat-state.repository';
import { CombatantRemover } from './application/combatant-remover';
import {
  SqliteProgressionRepository,
  type ProgressionRepository
} from './infrastructure/persistence/sqlite-progression.repository';

/**
 * The cadence domain at app scope: the progression records and the projected cadence state of
 * every session, and the combatant removal that characters calls through its port.
 */
export class CadenceModule {
  readonly progression: ProgressionRepository;
  readonly cadenceState: CadenceStateRepository;
  readonly combatantRemover: CombatantRemover;

  constructor(db: GameDb) {
    this.progression = new SqliteProgressionRepository(db);
    this.cadenceState = new SqliteCadenceStateRepository(db);
    this.combatantRemover = new CombatantRemover(this.cadenceState);
  }
}
