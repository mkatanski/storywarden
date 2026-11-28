import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type {
  ExpireEffectsInput,
  ExpireEffectsResult
} from '../../domain/runtime-subject-state.types';

/**
 * Expire effects and count others down, all of subjects in the session's campaign, and log it in
 * the session's event log.
 */
export class ExpireEffectsCommand extends Command<ExpireEffectsResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: ExpireEffectsInput
  ) {
    super();
  }
}
