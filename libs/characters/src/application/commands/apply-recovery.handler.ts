import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { mostRestrictiveVisibility } from '@storywarden/shared/domain';
import { promiseTry } from '@storywarden/shared/util';
import type { RecoveryApplicationResult } from '../../domain/runtime-subject-state.types';
import { CharacterScope } from '../characters/character-scope';
import { assertScopedSubject } from '../runtime-subjects';
import { RecoveryStateService } from '../state/recovery-state.service';
import {
  appendEffectStateChangedEvent,
  appendResourceStateChangedEvent
} from './append-runtime-state-events';
import { ApplyRecoveryCommand } from './apply-recovery.command';

/**
 * Applies the recovery to the subject, which must be in the campaign's scope, and logs each
 * resource change, each removed effect and then the recovery, with the most restrictive visibility
 * of its changes, in one transaction; then publishes the state's events.
 */
@CommandHandler(ApplyRecoveryCommand)
export class ApplyRecoveryHandler implements ICommandHandler<ApplyRecoveryCommand> {
  constructor(
    private readonly scope: CharacterScope,
    private readonly recoveries: RecoveryStateService,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute(command: ApplyRecoveryCommand): Promise<RecoveryApplicationResult> {
    return promiseTry(() => this.recover(command));
  }

  private recover({ session, request }: ApplyRecoveryCommand): RecoveryApplicationResult {
    const { state, result } = this.transactions.run(() => {
      assertScopedSubject(this.scope, session, request.subject);

      const recovery = this.recoveries.recover(session, request);
      const metadata = session.turn;

      for (const resourceChange of recovery.result.resourceChanges) {
        appendResourceStateChangedEvent({
          eventLog: this.eventLog,
          metadata,
          result: resourceChange,
          sessionId: session.sessionId,
          source: 'recovery'
        });
      }

      for (const effectChange of recovery.result.effectChanges) {
        appendEffectStateChangedEvent({
          eventLog: this.eventLog,
          metadata,
          sessionId: session.sessionId,
          effectStateId: effectChange.effectStateId,
          subject: effectChange.subject,
          effectId: effectChange.effectId,
          changeKind: 'removed',
          beforeStatus: 'active',
          afterStatus: 'removed',
          exclusiveSlotKey: recovery.state.effect(effectChange.effectStateId)?.exclusiveSlotKey,
          reasonCode: effectChange.reasonCode,
          visibility: effectChange.visibility,
          source: 'recovery'
        });
      }

      this.eventLog.append(
        session.sessionId,
        'recovery_applied',
        { ...recovery.result, context: request.context },
        {
          visibility: mostRestrictiveVisibility([
            ...recovery.result.resourceChanges.map((change) => change.visibility),
            ...recovery.result.effectChanges.map((change) => change.visibility)
          ]),
          turn: metadata
        }
      );

      return recovery;
    });

    this.publisher.mergeObjectContext(state).commit();
    return result;
  }
}
