import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CombatMutationResult, CompleteRestRequest } from '../../domain/combat.types';

/** Complete the session's rest in progress and apply its kind's recoveries. */
export class CompleteRestCommand extends Command<CombatMutationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: CompleteRestRequest
  ) {
    super();
  }
}
