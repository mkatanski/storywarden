import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CombatMutationResult, InterruptRestRequest } from '../../domain/combat.types';

/** Interrupt the session's rest in progress, without recoveries. */
export class InterruptRestCommand extends Command<CombatMutationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: InterruptRestRequest
  ) {
    super();
  }
}
