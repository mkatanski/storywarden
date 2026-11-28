import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type {
  RemoveEffectInput,
  RemoveEffectResult
} from '../../domain/runtime-subject-state.types';

/**
 * Remove an active effect of a subject in the session's campaign, and log it in the session's
 * event log.
 */
export class RemoveEffectCommand extends Command<RemoveEffectResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: RemoveEffectInput
  ) {
    super();
  }
}
