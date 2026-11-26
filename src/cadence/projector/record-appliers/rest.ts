import type { CadenceStateRepository } from '../../../db/repositories/cadence-state-repository.js';
import type { ProgressionRecord } from '../../types.js';
import { upsertSession } from '../session-state.js';

export function applyRestStarted(state: CadenceStateRepository, record: ProgressionRecord) {
  const previousRestState = state.getActiveRestState(record.sessionId);
  const restStateId = String(record.payload.restStateId);

  if (previousRestState && previousRestState.restStateId !== restStateId) {
    state.upsertRestState({
      ...previousRestState,
      status: 'interrupted'
    });
  }

  state.upsertRestState({
    restStateId: String(record.payload.restStateId),
    sessionId: record.sessionId,
    restKindId: String(record.payload.restKindId),
    status: 'in_progress',
    metadataJson: JSON.stringify(record.payload)
  });
  upsertSession(state, record.sessionId, {
    activeRestStateId: String(record.payload.restStateId)
  });
}

export function applyRestCompleted(state: CadenceStateRepository, record: ProgressionRecord) {
  state.upsertRestState({
    restStateId: String(record.payload.restStateId),
    sessionId: record.sessionId,
    restKindId: String(record.payload.restKindId),
    status: 'completed',
    metadataJson: JSON.stringify(record.payload)
  });
  upsertSession(state, record.sessionId, {
    activeRestStateId: null
  });
}

export function applyRestInterrupted(state: CadenceStateRepository, record: ProgressionRecord) {
  state.upsertRestState({
    restStateId: String(record.payload.restStateId),
    sessionId: record.sessionId,
    restKindId: String(record.payload.restKindId),
    status: 'interrupted',
    metadataJson: JSON.stringify(record.payload)
  });
  upsertSession(state, record.sessionId, {
    activeRestStateId: null
  });
}
