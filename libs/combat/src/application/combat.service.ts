import type { CombatCommand, CombatMutationResult, CombatSnapshot } from '../domain/combat.types';
import { promiseTry } from '@storywarden/shared/util';
import {
  dispatchCombatCommand,
  type CombatCommandHandlers
} from './combat-service/command-dispatch';
import { CombatCommands } from './combat-service/command-handlers/combat';
import { RestCommands } from './combat-service/command-handlers/rest';
import { TimeAndTravelCommands } from './combat-service/command-handlers/time-and-travel';
import { ProgressionCommitter } from './combat-service/commit';
import { ProgressionSideEffects } from './combat-service/side-effects';
import type { CombatServiceDeps } from './combat-service/types';

export type { CombatServiceDeps } from './combat-service/types';

/**
 * Runs one session's cadence commands. Each command is checked against the cadence state and
 * definitions, then committed as progression records in one transaction.
 */
export class CombatService {
  private readonly handlers: CombatCommandHandlers;

  constructor(private readonly deps: CombatServiceDeps) {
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
      ...new CombatCommands(deps.combatState, deps.combatDefinitions, committer).handlers(),
      ...new TimeAndTravelCommands(deps.sessionId, deps.combatDefinitions, committer).handlers(),
      ...new RestCommands({
        sessionId: deps.sessionId,
        combatState: deps.combatState,
        combatDefinitions: deps.combatDefinitions,
        committer
      }).handlers()
    };
  }

  getCombatState(): CombatSnapshot {
    return this.deps.projector.buildSnapshot(this.deps.sessionId);
  }

  execute(command: CombatCommand): Promise<CombatMutationResult> {
    return promiseTry(() => dispatchCombatCommand(this.handlers, command.kind, command));
  }
}
