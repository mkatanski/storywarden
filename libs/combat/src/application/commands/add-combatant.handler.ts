import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { RuntimeSubjectScope } from '@storywarden/characters';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatChanges } from './combat-changes';
import { AddCombatantCommand } from './add-combatant.command';

/**
 * Runs `CombatSession.addCombatant` in one change of the session's combat, once the combatant's
 * subject is in the session's scope and takes part in play: a character of its campaign or an
 * encounter entity of the session that it has not removed, whichever encounter the entity was
 * instantiated into.
 */
@CommandHandler(AddCombatantCommand)
export class AddCombatantHandler implements ICommandHandler<AddCombatantCommand> {
  constructor(
    private readonly changes: CombatChanges,
    private readonly subjects: RuntimeSubjectScope
  ) {}

  execute({ session, request }: AddCombatantCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat) => {
      this.subjects.requireActive(session, request.subject);
      combat.addCombatant(request);
    });
  }
}
