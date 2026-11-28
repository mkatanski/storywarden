import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { AttackResolutionRequest, AttackResolutionResult } from '../../domain/check.types';

/** Resolve an attack in the session's campaign, and log the result in the session's event log. */
export class ResolveAttackCommand extends Command<AttackResolutionResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: AttackResolutionRequest
  ) {
    super();
  }
}
