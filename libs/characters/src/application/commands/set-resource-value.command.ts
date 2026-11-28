import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type {
  SetResourceValueInput,
  ResourceMutationResult
} from '../../domain/runtime-subject-state.types';

/**
 * Set a subject's resource in the session's campaign to an exact value, and log the change in the
 * session's event log.
 */
export class SetResourceValueCommand extends Command<ResourceMutationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: SetResourceValueInput
  ) {
    super();
  }
}
