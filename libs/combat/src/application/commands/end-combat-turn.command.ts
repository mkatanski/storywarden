import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CombatMutationResult, CombatTurnRequest } from '../../domain/combat.types';

/** End a combatant's turn in an active encounter of the session. */
export class EndCombatTurnCommand extends Command<CombatMutationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: CombatTurnRequest
  ) {
    super();
  }
}
