import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatChanges } from './combat-changes';
import { AddCombatantCommand } from './add-combatant.command';

/** Runs `CombatSession.addCombatant` in one change of the session's combat. */
@CommandHandler(AddCombatantCommand)
export class AddCombatantHandler implements ICommandHandler<AddCombatantCommand> {
  constructor(private readonly changes: CombatChanges) {}

  execute({ session, request }: AddCombatantCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat) => {
      combat.addCombatant(request);
    });
  }
}
