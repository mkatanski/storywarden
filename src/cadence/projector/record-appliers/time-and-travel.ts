import type { CadenceStateRepository } from '../../../db/repositories/cadence-state-repository.js';
import type { ProgressionRecord } from '../../types.js';
import { upsertSession } from '../session-state.js';

export function applyTimeAdvanced(state: CadenceStateRepository, record: ProgressionRecord) {
  state.addElapsed({
    scopeType: 'session',
    scopeId: record.sessionId,
    unit: String(record.payload.unit),
    amount: Number(record.payload.amount)
  });
}

export function applyTravelPaceSet(state: CadenceStateRepository, record: ProgressionRecord) {
  const previousTravelState = state.getActiveTravelState(record.sessionId);
  const travelStateId = String(record.payload.travelStateId);

  if (previousTravelState && previousTravelState.travelStateId !== travelStateId) {
    state.upsertTravelState({
      ...previousTravelState,
      status: 'ended'
    });
  }

  state.upsertTravelState({
    travelStateId: String(record.payload.travelStateId),
    sessionId: record.sessionId,
    paceId: String(record.payload.paceId),
    status: 'active',
    metadataJson: JSON.stringify(record.payload)
  });
  upsertSession(state, record.sessionId, {
    activeTravelStateId: String(record.payload.travelStateId)
  });
}
