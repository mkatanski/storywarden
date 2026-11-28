import type { CombatDefinitionsDocument, CombatSnapshot } from '../../domain/combat.types';
import type { CombatStateRepository } from '../../infrastructure/persistence/sqlite-combat-state.repository';
import { getPrimaryEncounterCounterKey } from '../../domain/combat-definitions';

function toSnapshotTravelState(
  travelState: ReturnType<CombatStateRepository['getActiveTravelState']>
): CombatSnapshot['activeTravel'] {
  if (!travelState) {
    return null;
  }

  return {
    paceId: travelState.paceId
  };
}

function toSnapshotRestState(
  restState: ReturnType<CombatStateRepository['getActiveRestState']>
): CombatSnapshot['activeRest'] {
  if (!restState) {
    return null;
  }

  return {
    restKindId: restState.restKindId,
    status: restState.status
  };
}

function toPrimaryEncounterCounter(input: {
  combatDefinitions: CombatDefinitionsDocument;
  state: CombatStateRepository;
  encounterId: string;
}): NonNullable<CombatSnapshot['activeEncounter']>['primaryCounter'] {
  const counterKey = getPrimaryEncounterCounterKey(input.combatDefinitions);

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

export function buildCombatSnapshot(
  state: CombatStateRepository,
  combatDefinitions: CombatDefinitionsDocument,
  sessionId: string
): CombatSnapshot {
  const session = state.getSession(sessionId);
  const activeEncounter = session?.activeEncounterId
    ? state.getEncounter(session.activeEncounterId)
    : null;
  const primaryCounter = activeEncounter
    ? toPrimaryEncounterCounter({
        combatDefinitions,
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
