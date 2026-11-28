import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CombatMutationResult, AdvanceTimeRequest } from '../../domain/combat.types';

/** Advance the session's elapsed time. */
export class AdvanceTimeCommand extends Command<CombatMutationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: AdvanceTimeRequest
  ) {
    super();
  }
}
