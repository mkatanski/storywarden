import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type {
  ResourceAmountChangeInput,
  ResourceMutationResult
} from '../../domain/runtime-subject-state.types';

/**
 * Restore an amount of a subject's resource in the session's campaign, at most up to its maximum,
 * and log the change in the session's event log.
 */
export class RestoreResourceCommand extends Command<ResourceMutationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: ResourceAmountChangeInput
  ) {
    super();
  }
}
