import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { AppliedEffect } from '../../domain/applied-effect';
import type { RemoveEffectResult } from '../../domain/runtime-subject-state.types';
import { ReasonCode } from '../../domain/value-objects/reason-code';
import { RuntimeSubjectScope } from '../runtime-subject-scope';
import { RuntimeSubjectEffectRepository } from '../ports/runtime-subject-effect.repository';
import { RuntimeSubjectStateRepository } from '../ports/runtime-subject-state.repository';
import { appendEffectStateChangedEvent } from './append-runtime-state-events';
import { findScopedEffect } from './find-scoped-effect';
import { RemoveEffectCommand } from './remove-effect.command';

/**
 * Removes the active effect, whose subject must be in the session's scope, and logs it, in one
 * transaction; then publishes the state's events.
 */
@CommandHandler(RemoveEffectCommand)
export class RemoveEffectHandler implements ICommandHandler<RemoveEffectCommand> {
  constructor(
    private readonly scope: RuntimeSubjectScope,
    private readonly effects: RuntimeSubjectEffectRepository,
    private readonly states: RuntimeSubjectStateRepository,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute(command: RemoveEffectCommand): Promise<RemoveEffectResult> {
    return promiseTry(() => this.remove(command));
  }

  private remove({ session, request }: RemoveEffectCommand): RemoveEffectResult {
    const { state, result } = this.transactions.run(() => {
      const existing = findScopedEffect(this.effects, this.scope, session, request.effectStateId);
      const reasonCode = ReasonCode.of(request.reasonCode);
      const effectStateId = AppliedEffect.parseId(request.effectStateId);
      const loaded = this.publisher.mergeObjectContext(this.states.load(existing.subject));
      const removed = loaded.removeEffect(effectStateId, reasonCode);

      this.states.save(loaded);
      appendEffectStateChangedEvent({
        eventLog: this.eventLog,
        metadata: session.turn,
        sessionId: session.sessionId,
        effectStateId: removed.effectStateId,
        subject: removed.subject,
        effectId: removed.effectId,
        changeKind: 'removed',
        beforeStatus: existing.status,
        afterStatus: 'removed',
        exclusiveSlotKey: existing.exclusiveSlotKey,
        reasonCode: removed.reasonCode,
        visibility: removed.visibility,
        source: 'runtime_tool'
      });

      return { state: loaded, result: removed };
    });

    state.commit();
    return result;
  }
}
