import { randomUUID } from 'node:crypto';
import type {
  CadenceCommandByKind,
  CadenceCommandDeps,
  CadenceCommandHandlers
} from '../command-dispatch.js';
import { getActiveRestState, getKnownRestKind } from '../guards.js';
import { parseCharacterSubjects } from '../rest-subjects.js';

type RestCommandDeps = Pick<
  CadenceCommandDeps,
  'sessionId' | 'cadenceState' | 'cadenceDefinitions' | 'commit'
>;

function startRest(deps: RestCommandDeps, command: CadenceCommandByKind['start_rest']) {
  getKnownRestKind(deps.cadenceDefinitions, command.restKindId);
  return deps.commit([
    {
      scopeType: 'session',
      scopeId: deps.sessionId,
      kind: 'rest_started',
      payload: {
        restStateId: command.restStateId ?? randomUUID(),
        restKindId: command.restKindId,
        subjects: command.subjects
      }
    }
  ]);
}

function completeRest(deps: RestCommandDeps, command: CadenceCommandByKind['complete_rest']) {
  const activeRest = getActiveRestState(deps.cadenceState, deps.sessionId, command.restStateId);
  const restKind = getKnownRestKind(deps.cadenceDefinitions, activeRest.restKindId);
  const activeRestMetadata = JSON.parse(activeRest.metadataJson) as {
    subjects?: unknown;
  };

  return deps.commit([
    {
      scopeType: 'session',
      scopeId: deps.sessionId,
      kind: 'rest_completed',
      payload: {
        restStateId: command.restStateId,
        restKindId: activeRest.restKindId,
        elapsedUnit: command.elapsed.unit,
        elapsedAmount: command.elapsed.amount,
        interrupted: command.interrupted,
        subjects: parseCharacterSubjects(activeRestMetadata.subjects),
        completionRecoveries: restKind.completionRecoveries
      }
    }
  ]);
}

function interruptRest(deps: RestCommandDeps, command: CadenceCommandByKind['interrupt_rest']) {
  const activeRest = getActiveRestState(deps.cadenceState, deps.sessionId, command.restStateId);

  return deps.commit([
    {
      scopeType: 'session',
      scopeId: deps.sessionId,
      kind: 'rest_interrupted',
      payload: {
        restStateId: command.restStateId,
        restKindId: activeRest.restKindId
      }
    }
  ]);
}

export function createRestCommandHandlers(
  deps: RestCommandDeps
): Pick<CadenceCommandHandlers, 'start_rest' | 'complete_rest' | 'interrupt_rest'> {
  return {
    start_rest: (command) => startRest(deps, command),
    complete_rest: (command) => completeRest(deps, command),
    interrupt_rest: (command) => interruptRest(deps, command)
  };
}
