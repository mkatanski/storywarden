import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CombatMutationResult, SetInitiativeOrderRequest } from '../../domain/combat.types';

/** Replace the initiative order of an active encounter of the session. */
export class SetInitiativeOrderCommand extends Command<CombatMutationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: SetInitiativeOrderRequest
  ) {
    super();
  }
}
