import type { CadenceStateRepository } from '../../../db/repositories/cadence-state-repository.js';
import type { ProgressionRecordByKind } from '../../progression-records.js';
import { upsertSession } from '../session-state.js';

export function applyCombatStarted(
  state: CadenceStateRepository,
  record: ProgressionRecordByKind['combat_started']
) {
  state.upsertEncounter({
    encounterId: record.scopeId,
    sessionId: record.sessionId,
    status: 'active',
    activeCombatantId: null,
    activeTurnNumber: 0,
    initiativeOrderVersion: null
  });
  upsertSession(state, record.sessionId, {
    activeEncounterId: record.scopeId
  });
}

export function applyCombatEnded(
  state: CadenceStateRepository,
  record: ProgressionRecordByKind['combat_ended']
) {
  const encounter = state.getEncounter(record.scopeId);
  if (!encounter) {
    throw new Error(`Encounter not found: ${record.scopeId}`);
  }

  state.upsertEncounter({
    ...encounter,
    status: 'ended',
    activeCombatantId: null
  });
  upsertSession(state, record.sessionId, {
    activeEncounterId: null
  });
}

export function applyCombatantAdded(
  state: CadenceStateRepository,
  record: ProgressionRecordByKind['combatant_added']
) {
  const encounter = state.getEncounter(record.scopeId);
  const { payload } = record;

  state.replaceCombatants(record.scopeId, [
    ...state.listEncounterCombatants(record.scopeId),
    {
      combatantId: payload.combatantId,
      subject: payload.subject,
      characterId: payload.subject.kind === 'character' ? payload.subject.id : null,
      displayName: payload.displayName,
      sideKey: payload.sideKey ?? null,
      participationStatus: 'active',
      initiativeRank: null,
      initiativeScore: null,
      tieBreaker: null
    }
  ]);

  if (encounter) {
    state.upsertEncounter(encounter);
  }
}

export function applyCombatantRemoved(
  state: CadenceStateRepository,
  record: ProgressionRecordByKind['combatant_removed']
) {
  const removedCombatantId = record.payload.combatantId;
  const encounter = state.getEncounter(record.scopeId);

  if (encounter?.activeCombatantId === removedCombatantId) {
    state.upsertEncounter({
      ...encounter,
      activeCombatantId: null,
      activeTurnNumber: 0
    });
  }

  state.replaceCombatants(
    record.scopeId,
    state
      .listEncounterCombatants(record.scopeId)
      .map((combatant) =>
        combatant.combatantId === removedCombatantId
          ? { ...combatant, participationStatus: 'removed' as const }
          : combatant
      )
  );
  state.replaceCombatantSlots(record.scopeId, removedCombatantId, []);
}

export function applyInitiativeOrderSet(
  state: CadenceStateRepository,
  record: ProgressionRecordByKind['initiative_order_set']
) {
  state.replaceCombatants(
    record.scopeId,
    state.listEncounterCombatants(record.scopeId).map((combatant) => {
      const orderEntry = record.payload.order.find(
        (entry) => entry.combatantId === combatant.combatantId
      );

      return {
        ...combatant,
        initiativeRank: orderEntry?.rank ?? null,
        initiativeScore: orderEntry?.score ?? null,
        tieBreaker: orderEntry?.tieBreaker ?? null
      };
    })
  );
  state.upsertEncounter({
    ...(state.getEncounter(record.scopeId) ?? {
      encounterId: record.scopeId,
      sessionId: record.sessionId,
      status: 'active',
      activeCombatantId: null,
      activeTurnNumber: 0,
      initiativeOrderVersion: 0
    }),
    initiativeOrderVersion: (state.getEncounter(record.scopeId)?.initiativeOrderVersion ?? 0) + 1
  });
}

export function applyRoundAdvanced(
  state: CadenceStateRepository,
  record: ProgressionRecordByKind['round_advanced']
) {
  const { counterKey, amount } = record.payload;
  const current = state.getCounter({
    scopeType: 'encounter',
    scopeId: record.scopeId,
    counterKey
  });

  state.setCounter({
    scopeType: 'encounter',
    scopeId: record.scopeId,
    counterKey,
    value: (current?.value ?? 0) + amount
  });
}

export function applyTurnStarted(
  state: CadenceStateRepository,
  record: ProgressionRecordByKind['turn_started']
) {
  const encounter = state.getEncounter(record.scopeId);
  if (!encounter) {
    throw new Error(`Encounter not found: ${record.scopeId}`);
  }

  state.upsertEncounter({
    ...encounter,
    activeCombatantId: record.payload.combatantId,
    activeTurnNumber: record.payload.turnNumber
  });
}

export function applyTurnEnded() {
  // A finished turn changes no projected state beyond the session's last progression sequence.
}

// Handles both `action_slot_opened` and `action_slot_consumed`.
export function applyActionSlotChanged(
  state: CadenceStateRepository,
  record: ProgressionRecordByKind['action_slot_opened' | 'action_slot_consumed']
) {
  const { encounterId, combatantId, slotKey } = record.payload;
  const existing = state.listCombatantSlots(encounterId, combatantId);
  const nextState = record.kind === 'action_slot_opened' ? 'open' : 'consumed';

  state.replaceCombatantSlots(encounterId, combatantId, [
    ...existing.filter((slot) => slot.slotKey !== slotKey),
    { slotKey, state: nextState }
  ]);
}
