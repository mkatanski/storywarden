import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatChanges } from './combat-changes';
import { SetInitiativeOrderCommand } from './set-initiative-order.command';

/** Runs `CombatSession.setInitiativeOrder` in one change of the session's combat. */
@CommandHandler(SetInitiativeOrderCommand)
export class SetInitiativeOrderHandler implements ICommandHandler<SetInitiativeOrderCommand> {
  constructor(private readonly changes: CombatChanges) {}

  execute({ session, request }: SetInitiativeOrderCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat) => {
      combat.setInitiativeOrder(request);
    });
  }
}
