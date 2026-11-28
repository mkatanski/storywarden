import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CombatMutationResult, AddCombatantRequest } from '../../domain/combat.types';

/** Add a combatant to an active encounter of the session. */
export class AddCombatantCommand extends Command<CombatMutationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: AddCombatantRequest
  ) {
    super();
  }
}
