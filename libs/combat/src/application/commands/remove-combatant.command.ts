import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CombatMutationResult, RemoveCombatantRequest } from '../../domain/combat.types';

/** Remove a combatant from an active encounter of the session. */
export class RemoveCombatantCommand extends Command<CombatMutationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: RemoveCombatantRequest
  ) {
    super();
  }
}
