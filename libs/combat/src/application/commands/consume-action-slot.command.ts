import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CombatMutationResult, ConsumeActionSlotRequest } from '../../domain/combat.types';

/** Consume an open action slot of a combatant in an active encounter of the session. */
export class ConsumeActionSlotCommand extends Command<CombatMutationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: ConsumeActionSlotRequest
  ) {
    super();
  }
}
