import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatChanges } from './combat-changes';
import { EndCombatTurnCommand } from './end-combat-turn.command';

/** Runs `CombatSession.endCombatTurn` in one change of the session's combat. */
@CommandHandler(EndCombatTurnCommand)
export class EndCombatTurnHandler implements ICommandHandler<EndCombatTurnCommand> {
  constructor(private readonly changes: CombatChanges) {}

  execute({ session, request }: EndCombatTurnCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat) => {
      combat.endCombatTurn(request);
    });
  }
}
