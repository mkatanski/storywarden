import type { createCadenceStateRepository } from '../../../src/db/repositories/cadence-state-repository.js';
import type { ProgressionRecord } from '../../../src/cadence/progression-records.js';
import type { CadenceDefinitionsDocument, CadenceSnapshot } from '../../../src/cadence/types.js';

export type CadenceStateStub = Omit<
  ReturnType<typeof createCadenceStateRepository>,
  'listElapsedBySession' | 'listCountersBySession' | 'getActiveTravelState' | 'getActiveRestState'
> & {
  listElapsedBySession(sessionId: string): CadenceSnapshot['elapsed'];
  listCountersBySession(sessionId: string): CadenceSnapshot['counters'];
  getActiveTravelState(sessionId: string): {
    travelStateId: string;
    sessionId: string;
    paceId: string;
    status: 'active' | 'ended';
    metadataJson: string;
  } | null;
  getActiveRestState(sessionId: string): {
    restStateId: string;
    sessionId: string;
    restKindId: string;
    status: 'in_progress' | 'completed' | 'interrupted';
    metadataJson: string;
  } | null;
};

export function createProjectorStub(input: {
  cadenceState: CadenceStateStub;
  cadenceDefinitions: CadenceDefinitionsDocument;
}) {
  const cadenceDefinitions = input.cadenceDefinitions;

  return {
    applyRecords(sessionId: string, records: ProgressionRecord[]) {
      const session = input.cadenceState.getSession(sessionId) ?? {
        sessionId,
        activeEncounterId: null,
        activeTravelStateId: null,
        activeRestStateId: null,
        lastProgressionSequence: 0
      };

      input.cadenceState.upsertSession(session);

      for (const record of records) {
        if (record.kind === 'combat_started') {
          input.cadenceState.upsertEncounter({
            encounterId: record.scopeId,
            sessionId,
            status: 'active',
            activeCombatantId: null,
            activeTurnNumber: 0,
            initiativeOrderVersion: null
          });
          input.cadenceState.upsertSession({
            ...session,
            activeEncounterId: record.scopeId,
            lastProgressionSequence: record.sequence
          });
          continue;
        }

        if (record.kind === 'combat_ended') {
          const encounter = input.cadenceState.getEncounter(record.scopeId);
          if (encounter) {
            input.cadenceState.upsertEncounter({
              ...encounter,
              status: 'ended',
              activeCombatantId: null
            });
          }
          input.cadenceState.upsertSession({
            ...session,
            activeEncounterId: null,
            lastProgressionSequence: record.sequence
          });
          continue;
        }

        if (record.kind === 'combatant_added') {
          const { payload } = record;
          const existing = input.cadenceState.listEncounterCombatants(record.scopeId);
          input.cadenceState.replaceCombatants(record.scopeId, [
            ...existing.filter((combatant) => combatant.combatantId !== payload.combatantId),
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
          continue;
        }

        if (record.kind === 'combatant_removed') {
          const removedCombatantId = record.payload.combatantId;
          const encounter = input.cadenceState.getEncounter(record.scopeId);
          if (encounter?.activeCombatantId === removedCombatantId) {
            input.cadenceState.upsertEncounter({
              ...encounter,
              activeCombatantId: null,
              activeTurnNumber: 0
            });
          }
          const combatants = input.cadenceState
            .listEncounterCombatants(record.scopeId)
            .map((combatant) =>
              combatant.combatantId === removedCombatantId
                ? { ...combatant, participationStatus: 'removed' as const }
                : combatant
            );
          input.cadenceState.replaceCombatants(record.scopeId, combatants);
          input.cadenceState.replaceCombatantSlots(record.scopeId, removedCombatantId, []);
          continue;
        }

        if (record.kind === 'initiative_order_set') {
          const order = record.payload.order;
          const combatants = input.cadenceState
            .listEncounterCombatants(record.scopeId)
            .map((combatant) => {
              const entry = order.find((item) => item.combatantId === combatant.combatantId);

              return {
                ...combatant,
                initiativeRank: entry?.rank ?? null,
                initiativeScore: entry?.score ?? null,
                tieBreaker: entry?.tieBreaker ?? null
              };
            });
          input.cadenceState.replaceCombatants(record.scopeId, combatants);
          continue;
        }

        if (record.kind === 'round_advanced') {
          const { payload } = record;
          const current = input.cadenceState.getCounter({
            scopeType: 'encounter',
            scopeId: record.scopeId,
            counterKey: payload.counterKey
          });
          input.cadenceState.setCounter({
            scopeType: 'encounter',
            scopeId: record.scopeId,
            counterKey: payload.counterKey,
            value: (current?.value ?? 0) + payload.amount
          });
          continue;
        }

        if (record.kind === 'turn_started') {
          const { payload } = record;
          const encounter = input.cadenceState.getEncounter(record.scopeId);
          if (encounter) {
            input.cadenceState.upsertEncounter({
              ...encounter,
              activeCombatantId: payload.combatantId,
              activeTurnNumber: payload.turnNumber
            });
          }
          continue;
        }

        if (record.kind === 'action_slot_opened' || record.kind === 'action_slot_consumed') {
          const { payload } = record;
          const existing = input.cadenceState.listCombatantSlots(
            payload.encounterId,
            payload.combatantId
          );
          const state = record.kind === 'action_slot_opened' ? 'open' : 'consumed';
          input.cadenceState.replaceCombatantSlots(payload.encounterId, payload.combatantId, [
            ...existing.filter((slot) => slot.slotKey !== payload.slotKey),
            { slotKey: payload.slotKey, state }
          ]);
          continue;
        }

        if (record.kind === 'time_advanced') {
          const { payload } = record;
          input.cadenceState.addElapsed({
            scopeType: 'session',
            scopeId: sessionId,
            unit: payload.unit,
            amount: payload.amount
          });
          continue;
        }

        if (record.kind === 'travel_pace_set') {
          const { payload } = record;
          input.cadenceState.upsertTravelState({
            travelStateId: payload.travelStateId,
            sessionId,
            paceId: payload.paceId,
            status: 'active',
            metadataJson: JSON.stringify(payload)
          });
          input.cadenceState.upsertSession({
            ...session,
            activeTravelStateId: payload.travelStateId,
            lastProgressionSequence: record.sequence
          });
          continue;
        }

        if (record.kind === 'rest_started') {
          const { payload } = record;
          input.cadenceState.upsertRestState({
            restStateId: payload.restStateId,
            sessionId,
            restKindId: payload.restKindId,
            status: 'in_progress',
            metadataJson: JSON.stringify(payload)
          });
          input.cadenceState.upsertSession({
            ...session,
            activeRestStateId: payload.restStateId,
            lastProgressionSequence: record.sequence
          });
          continue;
        }

        if (record.kind === 'rest_completed' || record.kind === 'rest_interrupted') {
          const { payload } = record;
          input.cadenceState.upsertRestState({
            restStateId: payload.restStateId,
            sessionId,
            restKindId: payload.restKindId,
            status: record.kind === 'rest_completed' ? 'completed' : 'interrupted',
            metadataJson: JSON.stringify(record.payload)
          });
          input.cadenceState.upsertSession({
            ...session,
            activeRestStateId: null,
            lastProgressionSequence: record.sequence
          });
        }
      }
    },
    buildSnapshot(sessionId: string): CadenceSnapshot {
      const session = input.cadenceState.getSession(sessionId);
      const activeEncounter = session?.activeEncounterId
        ? input.cadenceState.getEncounter(session.activeEncounterId)
        : null;
      const activeTravelState = session?.activeTravelStateId
        ? input.cadenceState.getActiveTravelState(sessionId)
        : null;
      const activeRestState = session?.activeRestStateId
        ? input.cadenceState.getActiveRestState(sessionId)
        : null;
      const primaryCounterKey = cadenceDefinitions.counters[0]?.id ?? null;
      const primaryCounter =
        activeEncounter && primaryCounterKey
          ? {
              counterKey: primaryCounterKey,
              value:
                input.cadenceState.getCounter({
                  scopeType: 'encounter',
                  scopeId: activeEncounter.encounterId,
                  counterKey: primaryCounterKey
                })?.value ?? null
            }
          : null;

      return {
        activeEncounter: activeEncounter
          ? {
              encounterId: activeEncounter.encounterId,
              activeCombatantId: activeEncounter.activeCombatantId,
              activeTurnNumber: activeEncounter.activeTurnNumber,
              primaryCounter,
              combatants: input.cadenceState
                .listEncounterCombatants(activeEncounter.encounterId)
                .map((combatant) => ({
                  combatantId: combatant.combatantId,
                  subject: combatant.subject,
                  displayName: combatant.displayName,
                  ...(combatant.sideKey ? { sideKey: combatant.sideKey } : {}),
                  ...(combatant.initiativeRank !== null
                    ? { initiativeRank: combatant.initiativeRank }
                    : {}),
                  ...(combatant.initiativeScore !== null
                    ? { initiativeScore: combatant.initiativeScore }
                    : {}),
                  participationStatus: combatant.participationStatus
                })),
              activeCombatantSlots: activeEncounter.activeCombatantId
                ? input.cadenceState.listCombatantSlots(
                    activeEncounter.encounterId,
                    activeEncounter.activeCombatantId
                  )
                : []
            }
          : null,
        activeTravel: activeTravelState ? { paceId: activeTravelState.paceId } : null,
        activeRest: activeRestState
          ? {
              restKindId: activeRestState.restKindId,
              status: activeRestState.status
            }
          : null,
        elapsed: input.cadenceState.listElapsedBySession(sessionId),
        counters: input.cadenceState.listCountersBySession(sessionId)
      };
    }
  };
}
