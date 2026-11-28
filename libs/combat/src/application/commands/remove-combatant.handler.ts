import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatChanges } from './combat-changes';
import { RemoveCombatantCommand } from './remove-combatant.command';

/** Runs `CombatSession.removeCombatant` in one change of the session's combat. */
@CommandHandler(RemoveCombatantCommand)
export class RemoveCombatantHandler implements ICommandHandler<RemoveCombatantCommand> {
  constructor(private readonly changes: CombatChanges) {}

  execute({ session, request }: RemoveCombatantCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat) => {
      combat.removeCombatant(request);
    });
  }
}
