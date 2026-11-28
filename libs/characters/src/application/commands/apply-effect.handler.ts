import { randomUUID } from 'node:crypto';
import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { mostRestrictiveVisibility } from '@storywarden/shared/domain';
import { promiseTry } from '@storywarden/shared/util';
import { RuntimeStateDefinitions } from '../../domain/runtime-state-definitions';
import type { ApplyEffectResult } from '../../domain/runtime-subject-state.types';
import { ReasonCode } from '../../domain/value-objects/reason-code';
import { CharacterScope } from '../characters/character-scope';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import { RuntimeSubjectStateRepository } from '../ports/runtime-subject-state.repository';
import { assertScopedSubject } from '../runtime-subjects';
import { ApplyEffectCommand } from './apply-effect.command';
import { appendEffectStateChangedEvent } from './append-runtime-state-events';

/**
 * Applies the effect to the subject, which must be in the campaign's scope, under a new effect
 * state id, and logs the supersession, when the effect took an exclusive slot from another, and the
 * application, in one transaction; then publishes the state's events. Both entries take the most
 * restrictive visibility of the pair, so neither reveals the other.
 */
@CommandHandler(ApplyEffectCommand)
export class ApplyEffectHandler implements ICommandHandler<ApplyEffectCommand> {
  constructor(
    private readonly scope: CharacterScope,
    private readonly systems: CharactersSystemSource,
    private readonly states: RuntimeSubjectStateRepository,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute(command: ApplyEffectCommand): Promise<ApplyEffectResult> {
    return promiseTry(() => this.applyEffect(command));
  }

  private applyEffect({ session, request }: ApplyEffectCommand): ApplyEffectResult {
    const { state, result } = this.transactions.run(() => {
      assertScopedSubject(this.scope, session, request.subject);

      const reasonCode = ReasonCode.of(request.reasonCode);
      const definition = RuntimeStateDefinitions.of(this.systems.get(session.system)).effect(
        request.effectId
      );
      const loaded = this.publisher.mergeObjectContext(this.states.load(request.subject));
      const {
        result: applied,
        applied: effect,
        superseded
      } = loaded.applyEffect({
        effectStateId: randomUUID(),
        definition,
        reasonCode,
        state: request.state
      });

      this.states.save(loaded);

      const metadata = session.turn;
      const visibility = superseded
        ? mostRestrictiveVisibility([superseded.visibility, applied.visibility])
        : applied.visibility;

      if (superseded) {
        appendEffectStateChangedEvent({
          eventLog: this.eventLog,
          metadata,
          sessionId: session.sessionId,
          effectStateId: superseded.id,
          subject: loaded.subjectRef,
          effectId: superseded.effectId,
          changeKind: 'superseded',
          beforeStatus: 'active',
          afterStatus: 'superseded',
          exclusiveSlotKey: superseded.exclusiveSlotKey,
          reasonCode: applied.reasonCode,
          visibility,
          source: 'runtime_tool',
          replacedByEffectStateId: applied.effectStateId
        });
      }

      appendEffectStateChangedEvent({
        eventLog: this.eventLog,
        metadata,
        sessionId: session.sessionId,
        effectStateId: applied.effectStateId,
        subject: applied.subject,
        effectId: applied.effectId,
        changeKind: 'applied',
        beforeStatus: null,
        afterStatus: applied.status,
        exclusiveSlotKey: effect.exclusiveSlotKey,
        reasonCode: applied.reasonCode,
        visibility,
        source: 'runtime_tool',
        ...(applied.supersededEffectStateId
          ? { supersededEffectStateId: applied.supersededEffectStateId }
          : {})
      });

      return { state: loaded, result: applied };
    });

    state.commit();
    return result;
  }
}
