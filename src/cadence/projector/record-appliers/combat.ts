import type { CadenceStateRepository } from '../../../db/repositories/cadence-state-repository.js';
import type { RuntimeSubjectRef } from '../../../runtime-subjects/types.js';
import type { ProgressionRecord } from '../../types.js';
import { upsertSession } from '../session-state.js';

export function applyCombatStarted(state: CadenceStateRepository, record: ProgressionRecord) {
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

export function applyCombatEnded(state: CadenceStateRepository, record: ProgressionRecord) {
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

export function applyCombatantAdded(state: CadenceStateRepository, record: ProgressionRecord) {
  const encounter = state.getEncounter(record.scopeId);
  const payload = record.payload as {
    combatantId: string;
    displayName: string;
    subject: RuntimeSubjectRef;
    sideKey?: string;
  };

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

export function applyCombatantRemoved(state: CadenceStateRepository, record: ProgressionRecord) {
  const removedCombatantId = String(record.payload.combatantId);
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

export function applyInitiativeOrderSet(state: CadenceStateRepository, record: ProgressionRecord) {
  state.replaceCombatants(
    record.scopeId,
    state.listEncounterCombatants(record.scopeId).map((combatant) => {
      const orderEntry = (
        record.payload.order as Array<{
          combatantId: string;
          rank: number;
          score?: number;
          tieBreaker?: number;
        }>
      ).find((entry) => entry.combatantId === combatant.combatantId);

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

export function applyRoundAdvanced(state: CadenceStateRepository, record: ProgressionRecord) {
  const counterKey = String(record.payload.counterKey);
  const amount = Number(record.payload.amount);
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

export function applyTurnStarted(state: CadenceStateRepository, record: ProgressionRecord) {
  const encounter = state.getEncounter(record.scopeId);
  if (!encounter) {
    throw new Error(`Encounter not found: ${record.scopeId}`);
  }

  state.upsertEncounter({
    ...encounter,
    activeCombatantId: String(record.payload.combatantId),
    activeTurnNumber: Number(record.payload.turnNumber)
  });
}

export function applyTurnEnded() {
  // A finished turn changes no projected state beyond the session's last progression sequence.
}

// Handles both `action_slot_opened` and `action_slot_consumed`.
export function applyActionSlotChanged(state: CadenceStateRepository, record: ProgressionRecord) {
  const encounterId = String(record.payload.encounterId);
  const combatantId = String(record.payload.combatantId);
  const slotKey = String(record.payload.slotKey);
  const existing = state.listCombatantSlots(encounterId, combatantId);
  const nextState = record.kind === 'action_slot_opened' ? 'open' : 'consumed';

  state.replaceCombatantSlots(encounterId, combatantId, [
    ...existing.filter((slot) => slot.slotKey !== slotKey),
    { slotKey, state: nextState }
  ]);
}
