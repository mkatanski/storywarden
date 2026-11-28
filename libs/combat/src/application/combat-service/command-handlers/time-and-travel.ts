import { randomUUID } from 'node:crypto';
import type { CombatDefinitionsDocument, CombatMutationResult } from '../../../domain/combat.types';
import type { CombatCommandByKind, CombatCommandHandlers } from '../command-dispatch';
import type { ProgressionCommitter } from '../commit';
import { assertKnownTravelPace } from '../guards';

/** The session's time and travel commands. */
export class TimeAndTravelCommands {
  constructor(
    private readonly sessionId: string,
    private readonly combatDefinitions: CombatDefinitionsDocument,
    private readonly committer: ProgressionCommitter
  ) {}

  handlers(): Pick<CombatCommandHandlers, 'advance_time' | 'set_travel_pace'> {
    return {
      advance_time: (command) => this.advanceTime(command),
      set_travel_pace: (command) => this.setTravelPace(command)
    };
  }

  private advanceTime(command: CombatCommandByKind['advance_time']): CombatMutationResult {
    return this.committer.commit([
      {
        scopeType: 'session',
        scopeId: this.sessionId,
        kind: 'time_advanced',
        payload: {
          unit: command.unit,
          amount: command.amount
        }
      }
    ]);
  }

  private setTravelPace(command: CombatCommandByKind['set_travel_pace']): CombatMutationResult {
    assertKnownTravelPace(this.combatDefinitions, command.paceId);
    return this.committer.commit([
      {
        scopeType: 'session',
        scopeId: this.sessionId,
        kind: 'travel_pace_set',
        payload: {
          travelStateId: command.travelStateId ?? randomUUID(),
          paceId: command.paceId
        }
      }
    ]);
  }
}
