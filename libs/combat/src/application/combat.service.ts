import type {
  CadenceCommand,
  CadenceMutationResult,
  CadenceSnapshot
} from '../domain/combat.types';
import { promiseTry } from '@storywarden/shared/util';
import {
  dispatchCadenceCommand,
  type CadenceCommandHandlers
} from './combat-service/command-dispatch';
import { CombatCommands } from './combat-service/command-handlers/combat';
import { RestCommands } from './combat-service/command-handlers/rest';
import { TimeAndTravelCommands } from './combat-service/command-handlers/time-and-travel';
import { ProgressionCommitter } from './combat-service/commit';
import { ProgressionSideEffects } from './combat-service/side-effects';
import type { CadenceServiceDeps } from './combat-service/types';

export type { CadenceServiceDeps } from './combat-service/types';

/**
 * Runs one session's cadence commands. Each command is checked against the cadence state and
 * definitions, then committed as progression records in one transaction.
 */
export class CadenceService {
  private readonly handlers: CadenceCommandHandlers;

  constructor(private readonly deps: CadenceServiceDeps) {
    const committer = new ProgressionCommitter({
      sessionId: deps.sessionId,
      progression: deps.progression,
      projector: deps.projector,
      eventLog: deps.eventLog,
      getEventMetadata: deps.getEventMetadata,
      transaction: deps.transaction,
      sideEffects: new ProgressionSideEffects(deps)
    });

    this.handlers = {
      ...new CombatCommands(deps.cadenceState, deps.cadenceDefinitions, committer).handlers(),
      ...new TimeAndTravelCommands(deps.sessionId, deps.cadenceDefinitions, committer).handlers(),
      ...new RestCommands({
        sessionId: deps.sessionId,
        cadenceState: deps.cadenceState,
        cadenceDefinitions: deps.cadenceDefinitions,
        committer
      }).handlers()
    };
  }

  getCadenceState(): CadenceSnapshot {
    return this.deps.projector.buildSnapshot(this.deps.sessionId);
  }

  execute(command: CadenceCommand): Promise<CadenceMutationResult> {
    return promiseTry(() => dispatchCadenceCommand(this.handlers, command.kind, command));
  }
}
