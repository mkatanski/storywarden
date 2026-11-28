import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatChanges } from './combat-changes';
import { InterruptRestCommand } from './interrupt-rest.command';

/** Runs `CombatSession.interruptRest` in one change of the session's combat. */
@CommandHandler(InterruptRestCommand)
export class InterruptRestHandler implements ICommandHandler<InterruptRestCommand> {
  constructor(private readonly changes: CombatChanges) {}

  execute({ session, request }: InterruptRestCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat) => {
      combat.interruptRest(request);
    });
  }
}
