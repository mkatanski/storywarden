import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CombatMutationResult, StartRestRequest } from '../../domain/combat.types';

/** Start a rest of the session for one or more characters, as a new rest or the requested one. */
export class StartRestCommand extends Command<CombatMutationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: StartRestRequest
  ) {
    super();
  }
}
