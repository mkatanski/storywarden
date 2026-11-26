import type { CadenceCommand, CadenceMutationResult } from './types.js';
import { promiseTry } from '../core/promise-try.js';
import {
  dispatchCadenceCommand,
  type CadenceCommandDeps,
  type CadenceCommandHandlers
} from './service/command-dispatch.js';
import { createCombatCommandHandlers } from './service/command-handlers/combat.js';
import { createRestCommandHandlers } from './service/command-handlers/rest.js';
import { createTimeAndTravelCommandHandlers } from './service/command-handlers/time-and-travel.js';
import { commitProgressionRecords } from './service/commit.js';
import type { CadenceServiceInput } from './service/types.js';

export function createCadenceService(input: CadenceServiceInput) {
  const commandDeps: CadenceCommandDeps = {
    sessionId: input.sessionId,
    cadenceState: input.cadenceState,
    cadenceDefinitions: input.cadenceDefinitions,
    commit: (records) => commitProgressionRecords(input, records)
  };
  const handlers: CadenceCommandHandlers = {
    ...createCombatCommandHandlers(commandDeps),
    ...createTimeAndTravelCommandHandlers(commandDeps),
    ...createRestCommandHandlers(commandDeps)
  };

  return {
    getCadenceState() {
      return input.projector.buildSnapshot(input.sessionId);
    },
    execute(command: CadenceCommand): Promise<CadenceMutationResult> {
      return promiseTry(() => dispatchCadenceCommand(handlers, command.kind, command));
    }
  };
}
