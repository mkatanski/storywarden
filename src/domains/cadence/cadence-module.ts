import type { GameDb } from '#infra/db/database.js';
import {
  SqliteCadenceStateRepository,
  type CadenceStateRepository
} from './cadence-state-repository.js';
import { CombatantRemover } from './combatant-remover.js';
import {
  SqliteProgressionRepository,
  type ProgressionRepository
} from './progression-repository.js';

/**
 * The cadence domain at app scope: the progression records and the projected cadence state of
 * every session, and the combatant removal that actors calls through its port.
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
