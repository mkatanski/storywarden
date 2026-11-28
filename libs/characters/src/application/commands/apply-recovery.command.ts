import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type {
  ApplyRecoveryInput,
  RecoveryApplicationResult
} from '../../domain/runtime-subject-state.types';

/**
 * Apply a module-defined recovery to a subject in the session's campaign, and log each of its
 * changes and the recovery in the session's event log.
 */
export class ApplyRecoveryCommand extends Command<RecoveryApplicationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: ApplyRecoveryInput
  ) {
    super();
  }
}
