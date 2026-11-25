import type { CadenceDefinitionsDocument, CadenceSnapshot, ProgressionRecord } from './types.js';
import type { CadenceStateRepository } from '../db/repositories/cadence-state-repository.js';
import type { RuntimeSubjectRef } from '../runtime-subjects/types.js';
import { getPrimaryEncounterCounterKey } from './definitions.js';

type SessionCadenceStatePatch = Partial<{
  activeEncounterId: string | null;
  activeTravelStateId: string | null;
  activeRestStateId: string | null;
  lastProgressionSequence: number;
}>;

function toSnapshotTravelState(
  travelState: ReturnType<CadenceStateRepository['getActiveTravelState']>
): CadenceSnapshot['activeTravel'] {
  if (!travelState) {
    return null;
  }

  return {
    paceId: travelState.paceId
  };
}

function toSnapshotRestState(
  restState: ReturnType<CadenceStateRepository['getActiveRestState']>
): CadenceSnapshot['activeRest'] {
  if (!restState) {
    return null;
  }

  return {
    restKindId: restState.restKindId,
    status: restState.status
  };
}

function toPrimaryEncounterCounter(input: {
  cadenceDefinitions: CadenceDefinitionsDocument;
  state: CadenceStateRepository;
  encounterId: string;
}): NonNullable<CadenceSnapshot['activeEncounter']>['primaryCounter'] {
  const counterKey = getPrimaryEncounterCounterKey(input.cadenceDefinitions);

  if (!counterKey) {
    return null;
  }

  return {
    counterKey,
    value:
      input.state.getCounter({
        scopeType: 'encounter',
        scopeId: input.encounterId,
        counterKey
      })?.value ?? null
  };
}

export function createCadenceProjector(input: {
  state: CadenceStateRepository;
  cadenceDefinitions: CadenceDefinitionsDocument;
}) {
  function upsertSession(sessionId: string, patch: SessionCadenceStatePatch) {
    const current = input.state.getSession(sessionId) ?? {
      sessionId,
      activeEncounterId: null,
      activeTravelStateId: null,
      activeRestStateId: null,
      lastProgressionSequence: 0
    };

    input.state.upsertSession({
      ...current,
      ...patch
    });
  }

  function applyRecord(record: ProgressionRecord) {
    upsertSession(record.sessionId, {
      lastProgressionSequence: record.sequence
    });

    switch (record.kind) {
      case 'combat_started':
        input.state.upsertEncounter({
          encounterId: record.scopeId,
          sessionId: record.sessionId,
          status: 'active',
          activeCombatantId: null,
          activeTurnNumber: 0,
          initiativeOrderVersion: null
        });
        upsertSession(record.sessionId, {
          activeEncounterId: record.scopeId
        });
        return;
      case 'combat_ended': {
        const encounter = input.state.getEncounter(record.scopeId);
        if (!encounter) {
          throw new Error(`Encounter not found: ${record.scopeId}`);
        }

        input.state.upsertEncounter({
          ...encounter,
          status: 'ended',
          activeCombatantId: null
        });
        upsertSession(record.sessionId, {
          activeEncounterId: null
        });
        return;
      }
      case 'combatant_added': {
        const encounter = input.state.getEncounter(record.scopeId);
        const payload = record.payload as {
          combatantId: string;
          displayName: string;
          subject: RuntimeSubjectRef;
          sideKey?: string;
        };

        input.state.replaceCombatants(record.scopeId, [
          ...input.state.listEncounterCombatants(record.scopeId),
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
          input.state.upsertEncounter(encounter);
        }

        return;
      }
      case 'combatant_removed': {
        const removedCombatantId = String(record.payload.combatantId);
        const encounter = input.state.getEncounter(record.scopeId);

        if (encounter?.activeCombatantId === removedCombatantId) {
          input.state.upsertEncounter({
            ...encounter,
            activeCombatantId: null,
            activeTurnNumber: 0
          });
        }

        input.state.replaceCombatants(
          record.scopeId,
          input.state
            .listEncounterCombatants(record.scopeId)
            .map((combatant) =>
              combatant.combatantId === removedCombatantId
                ? { ...combatant, participationStatus: 'removed' as const }
                : combatant
            )
        );
        input.state.replaceCombatantSlots(record.scopeId, removedCombatantId, []);
        return;
      }
      case 'initiative_order_set':
        input.state.replaceCombatants(
          record.scopeId,
          input.state.listEncounterCombatants(record.scopeId).map((combatant) => {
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
        input.state.upsertEncounter({
          ...(input.state.getEncounter(record.scopeId) ?? {
            encounterId: record.scopeId,
            sessionId: record.sessionId,
            status: 'active',
            activeCombatantId: null,
            activeTurnNumber: 0,
            initiativeOrderVersion: 0
          }),
          initiativeOrderVersion:
            (input.state.getEncounter(record.scopeId)?.initiativeOrderVersion ?? 0) + 1
        });
        return;
      case 'round_advanced': {
        const counterKey = String(record.payload.counterKey);
        const amount = Number(record.payload.amount);
        const current = input.state.getCounter({
          scopeType: 'encounter',
          scopeId: record.scopeId,
          counterKey
        });

        input.state.setCounter({
          scopeType: 'encounter',
          scopeId: record.scopeId,
          counterKey,
          value: (current?.value ?? 0) + amount
        });
        return;
      }
      case 'turn_started': {
        const encounter = input.state.getEncounter(record.scopeId);
        if (!encounter) {
          throw new Error(`Encounter not found: ${record.scopeId}`);
        }

        input.state.upsertEncounter({
          ...encounter,
          activeCombatantId: String(record.payload.combatantId),
          activeTurnNumber: Number(record.payload.turnNumber)
        });
        return;
      }
      case 'turn_ended':
        return;
      case 'action_slot_opened':
      case 'action_slot_consumed': {
        const encounterId = String(record.payload.encounterId);
        const combatantId = String(record.payload.combatantId);
        const slotKey = String(record.payload.slotKey);
        const existing = input.state.listCombatantSlots(encounterId, combatantId);
        const nextState = record.kind === 'action_slot_opened' ? 'open' : 'consumed';

        input.state.replaceCombatantSlots(encounterId, combatantId, [
          ...existing.filter((slot) => slot.slotKey !== slotKey),
          { slotKey, state: nextState }
        ]);
        return;
      }
      case 'time_advanced':
        input.state.addElapsed({
          scopeType: 'session',
          scopeId: record.sessionId,
          unit: String(record.payload.unit),
          amount: Number(record.payload.amount)
        });
        return;
      case 'travel_pace_set':
        {
          const previousTravelState = input.state.getActiveTravelState(record.sessionId);
          const travelStateId = String(record.payload.travelStateId);

          if (previousTravelState && previousTravelState.travelStateId !== travelStateId) {
            input.state.upsertTravelState({
              ...previousTravelState,
              status: 'ended'
            });
          }
        }
        input.state.upsertTravelState({
          travelStateId: String(record.payload.travelStateId),
          sessionId: record.sessionId,
          paceId: String(record.payload.paceId),
          status: 'active',
          metadataJson: JSON.stringify(record.payload)
        });
        upsertSession(record.sessionId, {
          activeTravelStateId: String(record.payload.travelStateId)
        });
        return;
      case 'rest_started':
        {
          const previousRestState = input.state.getActiveRestState(record.sessionId);
          const restStateId = String(record.payload.restStateId);

          if (previousRestState && previousRestState.restStateId !== restStateId) {
            input.state.upsertRestState({
              ...previousRestState,
              status: 'interrupted'
            });
          }
        }
        input.state.upsertRestState({
          restStateId: String(record.payload.restStateId),
          sessionId: record.sessionId,
          restKindId: String(record.payload.restKindId),
          status: 'in_progress',
          metadataJson: JSON.stringify(record.payload)
        });
        upsertSession(record.sessionId, {
          activeRestStateId: String(record.payload.restStateId)
        });
        return;
      case 'rest_completed':
        input.state.upsertRestState({
          restStateId: String(record.payload.restStateId),
          sessionId: record.sessionId,
          restKindId: String(record.payload.restKindId),
          status: 'completed',
          metadataJson: JSON.stringify(record.payload)
        });
        upsertSession(record.sessionId, {
          activeRestStateId: null
        });
        return;
      case 'rest_interrupted':
        input.state.upsertRestState({
          restStateId: String(record.payload.restStateId),
          sessionId: record.sessionId,
          restKindId: String(record.payload.restKindId),
          status: 'interrupted',
          metadataJson: JSON.stringify(record.payload)
        });
        upsertSession(record.sessionId, {
          activeRestStateId: null
        });
        return;
      default:
        throw new Error(
          `Unsupported progression record kind: ${(record as { kind: string }).kind}`
        );
    }
  }

  return {
    applyRecords(sessionId: string, records: ProgressionRecord[]) {
      upsertSession(sessionId, {});

      for (const record of records) {
        applyRecord(record);
      }
    },
    buildSnapshot(sessionId: string): CadenceSnapshot {
      const session = input.state.getSession(sessionId);
      const activeEncounter = session?.activeEncounterId
        ? input.state.getEncounter(session.activeEncounterId)
        : null;
      const primaryCounter = activeEncounter
        ? toPrimaryEncounterCounter({
            cadenceDefinitions: input.cadenceDefinitions,
            state: input.state,
            encounterId: activeEncounter.encounterId
          })
        : null;

      return {
        activeEncounter: activeEncounter
          ? {
              encounterId: activeEncounter.encounterId,
              activeCombatantId: activeEncounter.activeCombatantId,
              activeTurnNumber: activeEncounter.activeTurnNumber,
              primaryCounter,
              combatants: input.state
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
                ? input.state.listCombatantSlots(
                    activeEncounter.encounterId,
                    activeEncounter.activeCombatantId
                  )
                : []
            }
          : null,
        activeTravel: toSnapshotTravelState(input.state.getActiveTravelState(sessionId)),
        activeRest: toSnapshotRestState(input.state.getActiveRestState(sessionId)),
        elapsed: input.state.listElapsedBySession(sessionId) as CadenceSnapshot['elapsed'],
        counters: input.state.listCountersBySession(sessionId) as CadenceSnapshot['counters']
      };
    }
  };
}
