import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatChanges } from './combat-changes';
import { ConsumeActionSlotCommand } from './consume-action-slot.command';

/** Runs `CombatSession.consumeActionSlot` in one change of the session's combat. */
@CommandHandler(ConsumeActionSlotCommand)
export class ConsumeActionSlotHandler implements ICommandHandler<ConsumeActionSlotCommand> {
  constructor(private readonly changes: CombatChanges) {}

  execute({ session, request }: ConsumeActionSlotCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat) => {
      combat.consumeActionSlot(request);
    });
  }
}
