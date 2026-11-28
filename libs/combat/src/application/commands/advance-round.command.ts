import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CombatMutationResult, AdvanceRoundRequest } from '../../domain/combat.types';

/** Advance a counter of an active encounter of the session, such as its round. */
export class AdvanceRoundCommand extends Command<CombatMutationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: AdvanceRoundRequest
  ) {
    super();
  }
}
