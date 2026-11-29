import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { mostRestrictiveVisibility } from '@storywarden/shared/domain';
import { promiseTry } from '@storywarden/shared/util';
import { EffectNotFoundError } from '../../domain/effect-not-found.error';
import { InvalidEffectRequestError } from '../../domain/invalid-effect-request.error';
import type {
  ExpireEffectsInput,
  ExpireEffectsResult,
  RuntimeSubjectEffectStateRow
} from '../../domain/runtime-subject-state.types';
import { RuntimeSubjectScope } from '../runtime-subject-scope';
import { RuntimeSubjectEffectRepository } from '../ports/runtime-subject-effect.repository';
import { CharacterEffectExpiry } from '../state/character-effect-expiry';
import { ExpireEffectsCommand } from './expire-effects.command';
import { findScopedEffect } from './find-scoped-effect';

/** Refuses a request that counts one effect down twice, before anything is read. */
function assertNoDuplicateDurationUpdates(
  durationUpdates: ExpireEffectsInput['durationUpdates']
): void {
  const seen = new Set<string>();

  for (const { effectStateId } of durationUpdates) {
    if (seen.has(effectStateId)) {
      throw InvalidEffectRequestError.duplicateDurationUpdate(effectStateId);
    }

    seen.add(effectStateId);
  }
}

/** The stored effects, each once, in the order the request first names them. */
function distinct(effects: RuntimeSubjectEffectStateRow[]): RuntimeSubjectEffectStateRow[] {
  return [...new Map(effects.map((effect) => [effect.id, effect] as const)).values()];
}

/**
 * Expires the effects and counts the others down, every one of a subject in the session's scope,
 * and logs the expiry with the most restrictive visibility of every effect it touched, in one
 * transaction; then publishes the states' events.
 */
@CommandHandler(ExpireEffectsCommand)
export class ExpireEffectsHandler implements ICommandHandler<ExpireEffectsCommand> {
  constructor(
    private readonly scope: RuntimeSubjectScope,
    private readonly effects: RuntimeSubjectEffectRepository,
    private readonly expiry: CharacterEffectExpiry,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute(command: ExpireEffectsCommand): Promise<ExpireEffectsResult> {
    return promiseTry(() => this.expire(command));
  }

  private expire({ session, request }: ExpireEffectsCommand): ExpireEffectsResult {
    assertNoDuplicateDurationUpdates(request.durationUpdates);

    const { states, result } = this.transactions.run(() => {
      const expiring = request.effectStateIds.map((effectStateId) =>
        findScopedEffect(this.effects, this.scope, session, effectStateId)
      );
      const counted = request.durationUpdates.map((update) => ({
        update,
        effect: findScopedEffect(this.effects, this.scope, session, update.effectStateId)
      }));
      const expiringById = new Map(expiring.map((effect) => [effect.id, effect] as const));
      const expiry = this.expiry.expire(session, {
        effectStateIds: request.effectStateIds,
        durationUpdates: counted.map(({ update, effect }) => ({
          ...update,
          effectStateId: effect.id
        })),
        reasonCode: request.reasonCode
      });
      const expired = expiry.result.expiredEffectIds.map((effectStateId) => {
        const effect = expiringById.get(effectStateId);

        if (!effect) {
          throw EffectNotFoundError.stored(effectStateId);
        }

        return effect;
      });

      this.eventLog.append(
        session.sessionId,
        'effects_expired',
        {
          expiredEffectIds: expiry.result.expiredEffectIds,
          durationUpdates: expiry.result.durationUpdates,
          reasonCode: expiry.result.reasonCode,
          effects: expired.map((effect) => ({
            effectStateId: effect.id,
            subject: effect.subject,
            effectId: effect.effectId,
            beforeStatus: effect.status,
            afterStatus: 'expired',
            ...(effect.exclusiveSlotKey ? { exclusiveSlotKey: effect.exclusiveSlotKey } : {})
          }))
        },
        {
          visibility: mostRestrictiveVisibility(
            distinct([...expiring, ...counted.map(({ effect }) => effect)]).map(
              (effect) => effect.visibility
            )
          ),
          turn: session.turn
        }
      );

      return expiry;
    });

    for (const state of states) {
      this.publisher.mergeObjectContext(state).commit();
    }

    return result;
  }
}
