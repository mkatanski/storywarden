import type { CadenceStateRepository } from '../../db/repositories/cadence-state-repository.js';
import type { ProgressionRecord, ProgressionRecordKind } from '../types.js';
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
} from './record-appliers/combat.js';
import {
  applyRestCompleted,
  applyRestInterrupted,
  applyRestStarted
} from './record-appliers/rest.js';
import { applyTimeAdvanced, applyTravelPaceSet } from './record-appliers/time-and-travel.js';
import { upsertSession } from './session-state.js';

type ProgressionRecordApplier = (state: CadenceStateRepository, record: ProgressionRecord) => void;

const recordAppliers: Record<ProgressionRecordKind, ProgressionRecordApplier> = {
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

export function applyProgressionRecord(state: CadenceStateRepository, record: ProgressionRecord) {
  upsertSession(state, record.sessionId, {
    lastProgressionSequence: record.sequence
  });

  if (!Object.hasOwn(recordAppliers, record.kind)) {
    throw new Error(`Unsupported progression record kind: ${record.kind}`);
  }

  recordAppliers[record.kind](state, record);
}
