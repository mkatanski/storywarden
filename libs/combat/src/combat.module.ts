import type { GameDb } from '@storywarden/core/database';
import {
  SqliteCombatStateRepository,
  type CombatStateRepository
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
  readonly combatState: CombatStateRepository;
  readonly combatantRemover: CombatantRemover;

  constructor(db: GameDb) {
    this.progression = new SqliteProgressionRepository(db);
    this.combatState = new SqliteCombatStateRepository(db);
    this.combatantRemover = new CombatantRemover(this.combatState);
  }
}
