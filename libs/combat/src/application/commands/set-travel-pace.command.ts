import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CombatMutationResult, SetTravelPaceRequest } from '../../domain/combat.types';

/** Set the session's travel pace, as a new travel or the requested one. */
export class SetTravelPaceCommand extends Command<CombatMutationResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: SetTravelPaceRequest
  ) {
    super();
  }
}
