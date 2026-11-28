import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { ApplyEffectInput, ApplyEffectResult } from '../../domain/runtime-subject-state.types';

/**
 * Apply a module-defined effect to a subject in the session's campaign, and log it, and the effect
 * it superseded, in the session's event log.
 */
export class ApplyEffectCommand extends Command<ApplyEffectResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: ApplyEffectInput
  ) {
    super();
  }
}
