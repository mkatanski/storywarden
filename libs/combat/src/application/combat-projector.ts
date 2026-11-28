import type {
  CadenceDefinitionsDocument,
  CadenceSnapshot,
  ProgressionRecord
} from '../domain/combat.types';
import type { CadenceStateRepository } from '../infrastructure/persistence/sqlite-combat-state.repository';
import { applyProgressionRecord } from './combat-projector/apply-record';
import { upsertSession } from './combat-projector/session-state';
import { buildCadenceSnapshot } from './combat-projector/snapshot';

/**
 * Projects committed progression records onto the cadence state, and reads a session's cadence
 * snapshot back from it.
 */
export class CadenceProjector {
  constructor(
    private readonly state: CadenceStateRepository,
    private readonly cadenceDefinitions: CadenceDefinitionsDocument
  ) {}

  /** Applies the records in order and moves the session's last progression sequence along. */
  applyRecords(sessionId: string, records: ProgressionRecord[]): void {
    upsertSession(this.state, sessionId, {});

    for (const record of records) {
      applyProgressionRecord(this.state, record);
    }
  }

  buildSnapshot(sessionId: string): CadenceSnapshot {
    return buildCadenceSnapshot(this.state, this.cadenceDefinitions, sessionId);
  }
}
