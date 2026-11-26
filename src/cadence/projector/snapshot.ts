import type { CadenceDefinitionsDocument, CadenceSnapshot } from '../types.js';
import type { CadenceStateRepository } from '../../db/repositories/cadence-state-repository.js';
import { getPrimaryEncounterCounterKey } from '../definitions.js';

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

export function buildCadenceSnapshot(
  input: {
    state: CadenceStateRepository;
    cadenceDefinitions: CadenceDefinitionsDocument;
  },
  sessionId: string
): CadenceSnapshot {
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
