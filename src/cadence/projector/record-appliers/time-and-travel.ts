import type { CadenceStateRepository } from '../../../db/repositories/cadence-state-repository.js';
import type { ProgressionRecordByKind } from '../../progression-records.js';
import { upsertSession } from '../session-state.js';

export function applyTimeAdvanced(
  state: CadenceStateRepository,
  record: ProgressionRecordByKind['time_advanced']
) {
  state.addElapsed({
    scopeType: 'session',
    scopeId: record.sessionId,
    unit: record.payload.unit,
    amount: record.payload.amount
  });
}

export function applyTravelPaceSet(
  state: CadenceStateRepository,
  record: ProgressionRecordByKind['travel_pace_set']
) {
  const previousTravelState = state.getActiveTravelState(record.sessionId);
  const { travelStateId, paceId } = record.payload;

  if (previousTravelState && previousTravelState.travelStateId !== travelStateId) {
    state.upsertTravelState({
      ...previousTravelState,
      status: 'ended'
    });
  }

  state.upsertTravelState({
    travelStateId,
    sessionId: record.sessionId,
    paceId,
    status: 'active',
    metadataJson: JSON.stringify(record.payload)
  });
  upsertSession(state, record.sessionId, {
    activeTravelStateId: travelStateId
  });
}
