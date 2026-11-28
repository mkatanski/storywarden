import { randomUUID } from 'node:crypto';
import type {
  CadenceDefinitionsDocument,
  CadenceMutationResult
} from '../../../domain/combat.types';
import type { CadenceCommandByKind, CadenceCommandHandlers } from '../command-dispatch';
import type { ProgressionCommitter } from '../commit';
import { assertKnownTravelPace } from '../guards';

/** The session's time and travel commands. */
export class TimeAndTravelCommands {
  constructor(
    private readonly sessionId: string,
    private readonly cadenceDefinitions: CadenceDefinitionsDocument,
    private readonly committer: ProgressionCommitter
  ) {}

  handlers(): Pick<CadenceCommandHandlers, 'advance_time' | 'set_travel_pace'> {
    return {
      advance_time: (command) => this.advanceTime(command),
      set_travel_pace: (command) => this.setTravelPace(command)
    };
  }

  private advanceTime(command: CadenceCommandByKind['advance_time']): CadenceMutationResult {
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

  private setTravelPace(command: CadenceCommandByKind['set_travel_pace']): CadenceMutationResult {
    assertKnownTravelPace(this.cadenceDefinitions, command.paceId);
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
