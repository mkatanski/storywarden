import { randomUUID } from 'node:crypto';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatChanges } from './combat-changes';
import { StartRestCommand } from './start-rest.command';

/** Starts the rest, as the requested rest or a new one. */
@CommandHandler(StartRestCommand)
export class StartRestHandler implements ICommandHandler<StartRestCommand> {
  constructor(private readonly changes: CombatChanges) {}

  execute({ session, request }: StartRestCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat, definitions) => {
      combat.startRest(request.restStateId ?? randomUUID(), request, definitions);
    });
  }
}
