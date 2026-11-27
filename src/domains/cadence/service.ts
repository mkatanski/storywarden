import type { CadenceCommand, CadenceMutationResult, CadenceSnapshot } from './types.js';
import { promiseTry } from '#shared/promise-try.js';
import { dispatchCadenceCommand, type CadenceCommandHandlers } from './service/command-dispatch.js';
import { CombatCommands } from './service/command-handlers/combat.js';
import { RestCommands } from './service/command-handlers/rest.js';
import { TimeAndTravelCommands } from './service/command-handlers/time-and-travel.js';
import { ProgressionCommitter } from './service/commit.js';
import { ProgressionSideEffects } from './service/side-effects.js';
import type { CadenceServiceDeps } from './service/types.js';

export type { CadenceServiceDeps } from './service/types.js';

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

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createCadenceService(deps: CadenceServiceDeps): CadenceService {
  return new CadenceService(deps);
}
