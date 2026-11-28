import { getPrimaryEncounterCounterKey } from '../../domain/combat-definitions';
import type { CombatDefinitionsDocument } from '../../domain/combat.types';
import type { CombatSnapshotReadModel } from '../../domain/read-models/combat-snapshot.read-model';
import type { CombatStateRepository } from '../ports/combat-state.repository';

function toSnapshotTravelState(
  travelState: ReturnType<CombatStateRepository['getActiveTravelState']>
): CombatSnapshotReadModel['activeTravel'] {
  if (!travelState) {
    return null;
  }

  return {
    paceId: travelState.paceId
  };
}

function toSnapshotRestState(
  restState: ReturnType<CombatStateRepository['getActiveRestState']>
): CombatSnapshotReadModel['activeRest'] {
  if (!restState) {
    return null;
  }

  return {
    restKindId: restState.restKindId,
    status: restState.status
  };
}

function toPrimaryEncounterCounter(input: {
  definitions: CombatDefinitionsDocument;
  state: CombatStateRepository;
  encounterId: string;
}): NonNullable<CombatSnapshotReadModel['activeEncounter']>['primaryCounter'] {
  const counterKey = getPrimaryEncounterCounterKey(input.definitions);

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

/**
 * The session's combat snapshot, read from the projected state; the definitions of its pinned
 * module name the primary encounter counter.
 */
export function readCombatSnapshot(
  state: CombatStateRepository,
  definitions: CombatDefinitionsDocument,
  sessionId: string
): CombatSnapshotReadModel {
  const session = state.getSession(sessionId);
  const activeEncounter = session?.activeEncounterId
    ? state.getEncounter(session.activeEncounterId)
    : null;
  const primaryCounter = activeEncounter
    ? toPrimaryEncounterCounter({
        definitions,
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
