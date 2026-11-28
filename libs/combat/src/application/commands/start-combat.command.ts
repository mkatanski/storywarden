import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CombatMutationResult, StartCombatRequest } from '../../domain/combat.types';

/** Start a combat encounter in the session, with its roster, initiative order and first turn. */
export class StartCombatCommand extends Command<CombatMutationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: StartCombatRequest
  ) {
    super();
  }
}
