import type { CadenceStateRepository } from '../../../db/repositories/cadence-state-repository.js';
import type { ProgressionRecordByKind } from '../../progression-records.js';
import { upsertSession } from '../session-state.js';

// The rest state keeps the payload of the record that last changed it as its metadata.
export function applyRestStarted(
  state: CadenceStateRepository,
  record: ProgressionRecordByKind['rest_started']
) {
  const previousRestState = state.getActiveRestState(record.sessionId);
  const { restStateId, restKindId } = record.payload;

  if (previousRestState && previousRestState.restStateId !== restStateId) {
    state.upsertRestState({
      ...previousRestState,
      status: 'interrupted'
    });
  }

  state.upsertRestState({
    restStateId,
    sessionId: record.sessionId,
    restKindId,
    status: 'in_progress',
    metadataJson: JSON.stringify(record.payload)
  });
  upsertSession(state, record.sessionId, {
    activeRestStateId: restStateId
  });
}

export function applyRestCompleted(
  state: CadenceStateRepository,
  record: ProgressionRecordByKind['rest_completed']
) {
  state.upsertRestState({
    restStateId: record.payload.restStateId,
    sessionId: record.sessionId,
    restKindId: record.payload.restKindId,
    status: 'completed',
    metadataJson: JSON.stringify(record.payload)
  });
  upsertSession(state, record.sessionId, {
    activeRestStateId: null
  });
}

export function applyRestInterrupted(
  state: CadenceStateRepository,
  record: ProgressionRecordByKind['rest_interrupted']
) {
  state.upsertRestState({
    restStateId: record.payload.restStateId,
    sessionId: record.sessionId,
    restKindId: record.payload.restKindId,
    status: 'interrupted',
    metadataJson: JSON.stringify(record.payload)
  });
  upsertSession(state, record.sessionId, {
    activeRestStateId: null
  });
}
