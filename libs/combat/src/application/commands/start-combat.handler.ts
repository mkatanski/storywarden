import { randomUUID } from 'node:crypto';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { RuntimeSubjectScope } from '@storywarden/characters';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatStateRepository } from '../ports/combat-state.repository';
import { CombatChanges } from './combat-changes';
import { StartCombatCommand } from './start-combat.command';

/**
 * Starts the encounter under the requested id, or a new one, once every combatant's subject is in
 * the session's scope and takes part in play: a character of its campaign or an encounter entity
 * of the session that it has not removed. A round counts down the effects of each combatant's
 * subject, so an unchecked subject would reach another campaign. Another session may have an
 * encounter with that id, which this session cannot see, so the handler reads whether one does
 * from the projected state, in the change's transaction.
 */
@CommandHandler(StartCombatCommand)
export class StartCombatHandler implements ICommandHandler<StartCombatCommand> {
  constructor(
    private readonly changes: CombatChanges,
    private readonly state: CombatStateRepository,
    private readonly subjects: RuntimeSubjectScope
  ) {}

  execute({ session, request }: StartCombatCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat, definitions) => {
      for (const { subject } of request.combatants) {
        this.subjects.requireActive(session, subject);
      }

      const encounterId = request.encounterId ?? randomUUID();
      const encounterIdInUse = this.state.getEncounter(encounterId) !== null;

      combat.startCombat(encounterId, request, definitions, encounterIdInUse);
    });
  }
}
