import { randomUUID } from 'node:crypto';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatStateRepository } from '../ports/combat-state.repository';
import { CombatChanges } from './combat-changes';
import { SetTravelPaceCommand } from './set-travel-pace.command';

/**
 * Sets the travel pace, as the requested travel or a new one. Another session may have a travel
 * with that id, which this session cannot see, so the handler reads whose it is from the
 * projected state, in the change's transaction.
 */
@CommandHandler(SetTravelPaceCommand)
export class SetTravelPaceHandler implements ICommandHandler<SetTravelPaceCommand> {
  constructor(
    private readonly changes: CombatChanges,
    private readonly state: CombatStateRepository
  ) {}

  execute({ session, request }: SetTravelPaceCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat, definitions) => {
      const travelStateId = request.travelStateId ?? randomUUID();
      const stored = this.state.getTravelState(travelStateId);

      combat.setTravelPace(
        travelStateId,
        request,
        definitions,
        stored !== null && stored.sessionId !== session.sessionId
      );
    });
  }
}
