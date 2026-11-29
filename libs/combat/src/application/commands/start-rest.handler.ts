import { randomUUID } from 'node:crypto';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { RuntimeSubjectScope } from '@storywarden/characters';
import type { CombatMutationResult } from '../../domain/combat.types';
import { CombatStateRepository } from '../ports/combat-state.repository';
import { CombatChanges } from './combat-changes';
import { StartRestCommand } from './start-rest.command';

/**
 * Starts the rest, as the requested rest or a new one, once every resting character is in the
 * campaign's character scope: completing the rest applies its recoveries to them. Another session
 * may have a rest with that id, which this session cannot see, so the handler reads whose it is
 * from the projected state, in the change's transaction.
 */
@CommandHandler(StartRestCommand)
export class StartRestHandler implements ICommandHandler<StartRestCommand> {
  constructor(
    private readonly changes: CombatChanges,
    private readonly state: CombatStateRepository,
    private readonly subjects: RuntimeSubjectScope
  ) {}

  execute({ session, request }: StartRestCommand): Promise<CombatMutationResult> {
    return this.changes.run(session, (combat, definitions) => {
      for (const subject of request.subjects) {
        this.subjects.require(session, subject);
      }

      const restStateId = request.restStateId ?? randomUUID();
      const stored = this.state.getRestState(restStateId);

      combat.startRest(
        restStateId,
        request,
        definitions,
        stored !== null && stored.sessionId !== session.sessionId
      );
    });
  }
}
