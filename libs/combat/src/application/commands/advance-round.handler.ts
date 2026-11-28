import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatChanges } from './combat-changes';
import { AdvanceRoundCommand } from './advance-round.command';

/** Runs `CombatSession.advanceRound` in one change of the session's combat. */
@CommandHandler(AdvanceRoundCommand)
export class AdvanceRoundHandler implements ICommandHandler<AdvanceRoundCommand> {
  constructor(private readonly changes: CombatChanges) {}

  execute({ session, request }: AdvanceRoundCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat, definitions) => {
      combat.advanceRound(request, definitions);
    });
  }
}
