import { randomUUID } from 'node:crypto';
import type { CombatMutationResult } from '../../../domain/combat.types';
import type { CombatCommandByKind, CombatCommandHandlers } from '../command-dispatch';
import type { ProgressionCommitter } from '../commit';
import { assertKnownTravelPace } from '../guards';
import type { CombatCall } from '../types';

/** The session's time and travel commands. */
export class TimeAndTravelCommands {
  constructor(private readonly committer: ProgressionCommitter) {}

  handlers(): Pick<CombatCommandHandlers, 'advance_time' | 'set_travel_pace'> {
    return {
      advance_time: (call, command) => this.advanceTime(call, command),
      set_travel_pace: (call, command) => this.setTravelPace(call, command)
    };
  }

  private advanceTime(
    call: CombatCall,
    command: CombatCommandByKind['advance_time']
  ): CombatMutationResult {
    return this.committer.commit(call, [
      {
        scopeType: 'session',
        scopeId: call.session.sessionId,
        kind: 'time_advanced',
        payload: {
          unit: command.unit,
          amount: command.amount
        }
      }
    ]);
  }

  private setTravelPace(
    call: CombatCall,
    command: CombatCommandByKind['set_travel_pace']
  ): CombatMutationResult {
    assertKnownTravelPace(call.definitions, command.paceId);
    return this.committer.commit(call, [
      {
        scopeType: 'session',
        scopeId: call.session.sessionId,
        kind: 'travel_pace_set',
        payload: {
          travelStateId: command.travelStateId ?? randomUUID(),
          paceId: command.paceId
        }
      }
    ]);
  }
}
