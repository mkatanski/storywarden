import type { CadenceStateRepository } from '../../infrastructure/persistence/sqlite-combat-state.repository';
import type {
  ProgressionRecord,
  ProgressionRecordByKind,
  ProgressionRecordKind
} from '../../domain/progression-record.types';
import {
  applyActionSlotChanged,
  applyCombatantAdded,
  applyCombatantRemoved,
  applyCombatEnded,
  applyCombatStarted,
  applyInitiativeOrderSet,
  applyRoundAdvanced,
  applyTurnEnded,
  applyTurnStarted
} from './record-appliers/combat';
import { applyRestCompleted, applyRestInterrupted, applyRestStarted } from './record-appliers/rest';
import { applyTimeAdvanced, applyTravelPaceSet } from './record-appliers/time-and-travel';
import { upsertSession } from './session-state';

type ProgressionRecordAppliers = {
  [Kind in ProgressionRecordKind]: (
    state: CadenceStateRepository,
    record: ProgressionRecordByKind[Kind]
  ) => void;
};

const recordAppliers: ProgressionRecordAppliers = {
  combat_started: applyCombatStarted,
  combat_ended: applyCombatEnded,
  combatant_added: applyCombatantAdded,
  combatant_removed: applyCombatantRemoved,
  initiative_order_set: applyInitiativeOrderSet,
  round_advanced: applyRoundAdvanced,
  turn_started: applyTurnStarted,
  turn_ended: applyTurnEnded,
  action_slot_opened: applyActionSlotChanged,
  action_slot_consumed: applyActionSlotChanged,
  time_advanced: applyTimeAdvanced,
  travel_pace_set: applyTravelPaceSet,
  rest_started: applyRestStarted,
  rest_completed: applyRestCompleted,
  rest_interrupted: applyRestInterrupted
};

function applyRecordOfKind<Kind extends ProgressionRecordKind>(
  state: CadenceStateRepository,
  kind: Kind,
  record: ProgressionRecordByKind[Kind]
) {
  if (!Object.hasOwn(recordAppliers, kind)) {
    throw new Error(`Unsupported progression record kind: ${kind}`);
  }

  recordAppliers[kind](state, record);
}

export function applyProgressionRecord(state: CadenceStateRepository, record: ProgressionRecord) {
  upsertSession(state, record.sessionId, {
    lastProgressionSequence: record.sequence
  });
  applyRecordOfKind(state, record.kind, record);
}
