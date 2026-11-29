import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { StartedTurn } from '../../domain/turn.types';

/**
 * Start the session's next turn under the policy version `policyVersionId`, which must be the
 * campaign's active one. A session that ended starts no turn.
 */
export class StartTurnCommand extends Command<StartedTurn> {
  constructor(
    readonly session: SessionContext,
    readonly policyVersionId: number
  ) {
    super();
  }
}
