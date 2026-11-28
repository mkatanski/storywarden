import type { CadenceDefinitionsDocument, CadenceSnapshot } from '../../domain/combat.types';
import type { CadenceStateRepository } from '../../infrastructure/persistence/sqlite-combat-state.repository';
import { getPrimaryEncounterCounterKey } from '../../domain/combat-definitions';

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
  state: CadenceStateRepository,
  cadenceDefinitions: CadenceDefinitionsDocument,
  sessionId: string
): CadenceSnapshot {
  const session = state.getSession(sessionId);
  const activeEncounter = session?.activeEncounterId
    ? state.getEncounter(session.activeEncounterId)
    : null;
  const primaryCounter = activeEncounter
    ? toPrimaryEncounterCounter({
        cadenceDefinitions,
        state,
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
          combatants: state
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
            ? state.listCombatantSlots(
                activeEncounter.encounterId,
                activeEncounter.activeCombatantId
              )
            : []
        }
      : null,
    activeTravel: toSnapshotTravelState(state.getActiveTravelState(sessionId)),
    activeRest: toSnapshotRestState(state.getActiveRestState(sessionId)),
    elapsed: state.listElapsedBySession(sessionId),
    counters: state.listCountersBySession(sessionId)
  };
}
