import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CombatMutationResult, EndCombatRequest } from '../../domain/combat.types';

/** End an active encounter of the session. */
export class EndCombatCommand extends Command<CombatMutationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: EndCombatRequest
  ) {
    super();
  }
}
