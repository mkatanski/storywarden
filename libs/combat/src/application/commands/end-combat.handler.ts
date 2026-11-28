import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatChanges } from './combat-changes';
import { EndCombatCommand } from './end-combat.command';

/** Runs `CombatSession.endCombat` in one change of the session's combat. */
@CommandHandler(EndCombatCommand)
export class EndCombatHandler implements ICommandHandler<EndCombatCommand> {
  constructor(private readonly changes: CombatChanges) {}

  execute({ session, request }: EndCombatCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat) => {
      combat.endCombat(request.encounterId);
    });
  }
}
