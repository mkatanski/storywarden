import type { CadenceDefinitionsDocument, CadenceSnapshot, ProgressionRecord } from './types.js';
import type { CadenceStateRepository } from '../db/repositories/cadence-state-repository.js';
import { applyProgressionRecord } from './projector/apply-record.js';
import { upsertSession } from './projector/session-state.js';
import { buildCadenceSnapshot } from './projector/snapshot.js';

export function createCadenceProjector(input: {
  state: CadenceStateRepository;
  cadenceDefinitions: CadenceDefinitionsDocument;
}) {
  return {
    applyRecords(sessionId: string, records: ProgressionRecord[]) {
      upsertSession(input.state, sessionId, {});

      for (const record of records) {
        applyProgressionRecord(input.state, record);
      }
    },
    buildSnapshot(sessionId: string): CadenceSnapshot {
      return buildCadenceSnapshot(input, sessionId);
    }
  };
}
