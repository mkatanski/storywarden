import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatChanges } from './combat-changes';
import { CompleteRestCommand } from './complete-rest.command';

/** Runs `CombatSession.completeRest` in one change of the session's combat. */
@CommandHandler(CompleteRestCommand)
export class CompleteRestHandler implements ICommandHandler<CompleteRestCommand> {
  constructor(private readonly changes: CombatChanges) {}

  execute({ session, request }: CompleteRestCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat, definitions) => {
      combat.completeRest(request, definitions);
    });
  }
}
