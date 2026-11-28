import { randomUUID } from 'node:crypto';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatStateRepository } from '../ports/combat-state.repository';
import { CombatChanges } from './combat-changes';
import { StartCombatCommand } from './start-combat.command';

/**
 * Starts the encounter under the requested id, or a new one. Another session may have an
 * encounter with that id, which this session cannot see, so the handler reads whether one does
 * from the projected state, in the change's transaction.
 */
@CommandHandler(StartCombatCommand)
export class StartCombatHandler implements ICommandHandler<StartCombatCommand> {
  constructor(
    private readonly changes: CombatChanges,
    private readonly state: CombatStateRepository
  ) {}

  execute({ session, request }: StartCombatCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat, definitions) => {
      const encounterId = request.encounterId ?? randomUUID();
      const encounterIdInUse = this.state.getEncounter(encounterId) !== null;

      combat.startCombat(encounterId, request, definitions, encounterIdInUse);
    });
  }
}
