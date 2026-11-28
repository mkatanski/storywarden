import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatChanges } from './combat-changes';
import { AdvanceTimeCommand } from './advance-time.command';

/** Runs `CombatSession.advanceTime` in one change of the session's combat. */
@CommandHandler(AdvanceTimeCommand)
export class AdvanceTimeHandler implements ICommandHandler<AdvanceTimeCommand> {
  constructor(private readonly changes: CombatChanges) {}

  execute({ session, request }: AdvanceTimeCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat) => {
      combat.advanceTime(request);
    });
  }
}
