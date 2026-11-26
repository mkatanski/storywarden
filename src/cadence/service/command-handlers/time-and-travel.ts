import { randomUUID } from 'node:crypto';
import type {
  CadenceCommandByKind,
  CadenceCommandDeps,
  CadenceCommandHandlers
} from '../command-dispatch.js';
import { assertKnownTravelPace } from '../guards.js';

type TimeAndTravelCommandDeps = Pick<
  CadenceCommandDeps,
  'sessionId' | 'cadenceDefinitions' | 'commit'
>;

function advanceTime(
  deps: TimeAndTravelCommandDeps,
  command: CadenceCommandByKind['advance_time']
) {
  return deps.commit([
    {
      scopeType: 'session',
      scopeId: deps.sessionId,
      kind: 'time_advanced',
      payload: {
        unit: command.unit,
        amount: command.amount
      }
    }
  ]);
}

function setTravelPace(
  deps: TimeAndTravelCommandDeps,
  command: CadenceCommandByKind['set_travel_pace']
) {
  assertKnownTravelPace(deps.cadenceDefinitions, command.paceId);
  return deps.commit([
    {
      scopeType: 'session',
      scopeId: deps.sessionId,
      kind: 'travel_pace_set',
      payload: {
        travelStateId: command.travelStateId ?? randomUUID(),
        paceId: command.paceId
      }
    }
  ]);
}

export function createTimeAndTravelCommandHandlers(
  deps: TimeAndTravelCommandDeps
): Pick<CadenceCommandHandlers, 'advance_time' | 'set_travel_pace'> {
  return {
    advance_time: (command) => advanceTime(deps, command),
    set_travel_pace: (command) => setTravelPace(deps, command)
  };
}
