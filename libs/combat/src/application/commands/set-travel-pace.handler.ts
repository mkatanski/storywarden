import { randomUUID } from 'node:crypto';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatChanges } from './combat-changes';
import { SetTravelPaceCommand } from './set-travel-pace.command';

/** Sets the travel pace, as the requested travel or a new one. */
@CommandHandler(SetTravelPaceCommand)
export class SetTravelPaceHandler implements ICommandHandler<SetTravelPaceCommand> {
  constructor(private readonly changes: CombatChanges) {}

  execute({ session, request }: SetTravelPaceCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat, definitions) => {
      combat.setTravelPace(request.travelStateId ?? randomUUID(), request, definitions);
    });
  }
}
