import type { CadenceStateRepository } from '../../../infrastructure/persistence/sqlite-combat-state.repository';
import type { ProgressionRecordByKind } from '../../../domain/progression-record.types';
import { upsertSession } from '../session-state';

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
