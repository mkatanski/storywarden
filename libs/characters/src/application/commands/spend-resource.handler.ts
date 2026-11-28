import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { RuntimeStateDefinitions } from '../../domain/runtime-state-definitions';
import type { ResourceMutationResult } from '../../domain/runtime-subject-state.types';
import { ReasonCode } from '../../domain/value-objects/reason-code';
import { ResourceAmount } from '../../domain/value-objects/resource-amount';
import { CharacterScope } from '../characters/character-scope';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import { RuntimeSubjectStateRepository } from '../ports/runtime-subject-state.repository';
import { assertScopedSubject } from '../runtime-subjects';
import { appendResourceStateChangedEvent } from './append-runtime-state-events';
import { SpendResourceCommand } from './spend-resource.command';

/**
 * Spends the amount from the subject's resource, which must be in the campaign's scope and defined
 * by its module, and logs the change, in one transaction; then publishes the state's events.
 */
@CommandHandler(SpendResourceCommand)
export class SpendResourceHandler implements ICommandHandler<SpendResourceCommand> {
  constructor(
    private readonly scope: CharacterScope,
    private readonly systems: CharactersSystemSource,
    private readonly states: RuntimeSubjectStateRepository,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute(command: SpendResourceCommand): Promise<ResourceMutationResult> {
    return promiseTry(() => this.spend(command));
  }

  private spend({ session, request }: SpendResourceCommand): ResourceMutationResult {
    const { state, result } = this.transactions.run(() => {
      assertScopedSubject(this.scope, session, request.subject);

      const amount = ResourceAmount.of(request.amount);
      const reasonCode = ReasonCode.of(request.reasonCode);

      RuntimeStateDefinitions.of(this.systems.get(session.system)).resource(request.resourceId);

      const loaded = this.publisher.mergeObjectContext(this.states.load(request.subject));
      const change = loaded.spendResource(request.resourceId, amount, reasonCode);

      this.states.save(loaded);
      appendResourceStateChangedEvent({
        eventLog: this.eventLog,
        metadata: session.turn,
        result: change,
        sessionId: session.sessionId,
        source: 'runtime_tool'
      });

      return { state: loaded, result: change };
    });

    state.commit();
    return result;
  }
}
