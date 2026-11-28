import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatChanges } from './combat-changes';
import { StartCombatTurnCommand } from './start-combat-turn.command';

/** Runs `CombatSession.startCombatTurn` in one change of the session's combat. */
@CommandHandler(StartCombatTurnCommand)
export class StartCombatTurnHandler implements ICommandHandler<StartCombatTurnCommand> {
  constructor(private readonly changes: CombatChanges) {}

  execute({ session, request }: StartCombatTurnCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat, definitions) => {
      combat.startCombatTurn(request, definitions);
    });
  }
}
