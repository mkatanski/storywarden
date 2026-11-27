import type { CadenceDefinitionsDocument, CadenceSnapshot, ProgressionRecord } from './types.js';
import type { CadenceStateRepository } from './cadence-state-repository.js';
import { applyProgressionRecord } from './projector/apply-record.js';
import { upsertSession } from './projector/session-state.js';
import { buildCadenceSnapshot } from './projector/snapshot.js';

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

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createCadenceProjector(input: {
  state: CadenceStateRepository;
  cadenceDefinitions: CadenceDefinitionsDocument;
}): CadenceProjector {
  return new CadenceProjector(input.state, input.cadenceDefinitions);
}
