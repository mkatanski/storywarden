import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type {
  ResourceAmountChangeInput,
  ResourceMutationResult
} from '../../domain/runtime-subject-state.types';

/**
 * Spend an amount of a subject's resource in the session's campaign, and log the change in the
 * session's event log.
 */
export class SpendResourceCommand extends Command<ResourceMutationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: ResourceAmountChangeInput
  ) {
    super();
  }
}
