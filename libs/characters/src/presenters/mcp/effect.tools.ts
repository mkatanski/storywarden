import { Injectable } from '@nestjs/common';
import * as z from 'zod';
import {
  mostRestrictiveVisibility,
  visibilitySchema,
  type RuntimeSubjectRef,
  type SessionContext
} from '@storywarden/shared/domain';
import {
  EffectStateService,
  type ApplyEffectResult,
  type EffectExpiryContext,
  type EffectExpiryEvaluation,
  type RuntimeDuration
} from '../../application/state/effect-state.service';
import { CharacterScope } from '../../application/characters/character-scope';
import { RuntimeSubjectEffectRepository } from '../../application/ports/runtime-subject-effect.repository';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import {
  nonEmptyStringInputSchema,
  runtimeSubjectRefOutputSchema,
  stringOrIntIdInputSchema,
  Tool
} from '@storywarden/core/mcp';
import { appendEffectStateChangedEvent } from './runtime-state-events';
import { assertScopedSubject, characterSubject } from './runtime-subjects';

const runtimeDurationOutputSchema: z.ZodType<RuntimeDuration> = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('indefinite')
  }),
  z.object({
    kind: z.literal('elapsed_time'),
    unit: z.string().min(1),
    remaining: z.number().int().positive()
  }),
  z.object({
    kind: z.literal('step_count'),
    counter: z.string().min(1),
    remaining: z.number().int().positive()
  }),
  z.object({
    kind: z.literal('until_recovery'),
    recoveryId: z.string().min(1)
  })
]);

const runtimeDurationInputSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('indefinite')
  }),
  z.object({
    kind: z.literal('elapsed_time'),
    unit: nonEmptyStringInputSchema,
    remaining: z.number().int().positive()
  }),
  z.object({
    kind: z.literal('step_count'),
    counter: nonEmptyStringInputSchema,
    remaining: z.number().int().positive()
  }),
  z.object({
    kind: z.literal('until_recovery'),
    recoveryId: nonEmptyStringInputSchema
  })
]);

const effectExpiryContextInputSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('elapsed_time'),
    unit: nonEmptyStringInputSchema,
    amount: z.number().int().positive()
  }),
  z.object({
    kind: z.literal('step_advanced'),
    counter: nonEmptyStringInputSchema,
    amount: z.number().int().positive()
  }),
  z.object({
    kind: z.literal('recovery_completed'),
    recoveryId: nonEmptyStringInputSchema
  })
]);

const applyEffectResultSchema = z.object({
  effectStateId: z.string().min(1),
  effectId: z.string().min(1),
  subject: runtimeSubjectRefOutputSchema,
  changeKind: z.literal('applied'),
  status: z.literal('active'),
  reasonCode: z.string().min(1),
  visibility: visibilitySchema,
  supersededEffectStateId: z.string().min(1).optional()
});

export const removeEffectResultSchema = z.object({
  effectStateId: z.string().min(1),
  effectId: z.string().min(1),
  subject: runtimeSubjectRefOutputSchema,
  changeKind: z.literal('removed'),
  reasonCode: z.string().min(1),
  visibility: visibilitySchema
});

const durationUpdateOutputSchema = z.object({
  effectStateId: z.string().min(1),
  duration: runtimeDurationOutputSchema
});

const durationUpdatesInputSchema = z.array(
  z.object({
    effectStateId: nonEmptyStringInputSchema,
    duration: runtimeDurationInputSchema
  })
);

const applyEffectInput = z.object({
  characterId: nonEmptyStringInputSchema,
  effectId: nonEmptyStringInputSchema,
  reasonCode: nonEmptyStringInputSchema,
  state: z.record(z.string(), z.unknown()).optional()
});

const removeEffectInput = z.object({
  effectStateId: stringOrIntIdInputSchema,
  reasonCode: nonEmptyStringInputSchema
});

const evaluateEffectExpiryInput = z.object({
  characterId: nonEmptyStringInputSchema,
  context: effectExpiryContextInputSchema
});

const evaluateEffectExpiryOutput = z.object({
  expiringEffectIds: z.array(z.string().min(1)),
  durationUpdates: z.array(durationUpdateOutputSchema)
});

const expireEffectsInput = z.object({
  effectStateIds: z.array(stringOrIntIdInputSchema),
  durationUpdates: durationUpdatesInputSchema,
  reasonCode: nonEmptyStringInputSchema
});

const expireEffectsOutput = z.object({
  expiredEffectIds: z.array(z.string().min(1)),
  durationUpdates: z.array(durationUpdateOutputSchema),
  reasonCode: z.string().min(1)
});

/** A domain check, not a shape check: it runs in the handler, after the input parsed. */
function assertNoDuplicateDurationUpdates(durationUpdates: Array<{ effectStateId: string }>) {
  const seen = new Set<string>();

  for (const { effectStateId } of durationUpdates) {
    if (seen.has(effectStateId)) {
      throw new Error(`Duplicate duration update for effect state ${effectStateId}`);
    }

    seen.add(effectStateId);
  }
}

/**
 * The tools that apply, remove and expire the live runtime effects of a character in the campaign's
 * character scope, through the effect state service; each change is logged.
 */
@Injectable()
export class EffectTools {
  constructor(
    private readonly characterScope: CharacterScope,
    private readonly runtimeSubjectEffects: RuntimeSubjectEffectRepository,
    private readonly effectStateService: EffectStateService,
    private readonly eventLog: EventLogRepository,
    private readonly transaction: TransactionRunner
  ) {}

  @Tool({
    name: 'apply_effect',
    description: 'Apply a live runtime effect to a character.',
    input: applyEffectInput,
    output: applyEffectResultSchema
  })
  applyEffect(
    { characterId, effectId, reasonCode, state }: z.output<typeof applyEffectInput>,
    session: SessionContext
  ): Promise<z.output<typeof applyEffectResultSchema>> {
    return promiseTry(() =>
      this.transaction.run(() =>
        this.applySubjectEffect(session, {
          subject: characterSubject(characterId),
          effectId,
          reasonCode,
          ...(state ? { state } : {})
        })
      )
    );
  }

  @Tool({
    name: 'remove_effect',
    description: 'Remove one active runtime effect.',
    input: removeEffectInput,
    output: removeEffectResultSchema
  })
  removeEffect(
    { effectStateId, reasonCode }: z.output<typeof removeEffectInput>,
    session: SessionContext
  ): Promise<z.output<typeof removeEffectResultSchema>> {
    return promiseTry(() =>
      this.transaction.run(() => {
        const existingEffect = this.getScopedEffectState(session, effectStateId);
        const removed = this.effectStateService.removeEffect({ effectStateId, reasonCode });

        appendEffectStateChangedEvent({
          eventLog: this.eventLog,
          metadata: session.turn,
          sessionId: session.sessionId,
          effectStateId: removed.effectStateId,
          subject: removed.subject,
          effectId: removed.effectId,
          changeKind: 'removed',
          beforeStatus: existingEffect.status,
          afterStatus: 'removed',
          exclusiveSlotKey: existingEffect.exclusiveSlotKey,
          reasonCode: removed.reasonCode,
          visibility: removed.visibility,
          source: 'runtime_tool'
        });

        return removed;
      })
    );
  }

  @Tool({
    name: 'evaluate_effect_expiry',
    description: 'Evaluate which active effects should expire for a progression context.',
    input: evaluateEffectExpiryInput,
    output: evaluateEffectExpiryOutput
  })
  evaluateEffectExpiry(
    { characterId, context }: z.output<typeof evaluateEffectExpiryInput>,
    session: SessionContext
  ): Promise<z.output<typeof evaluateEffectExpiryOutput>> {
    return promiseTry(() =>
      this.evaluateSubjectEffectExpiry(session, { subject: characterSubject(characterId), context })
    );
  }

  @Tool({
    name: 'expire_effects',
    description: 'Commit effect expiry and duration updates after evaluation.',
    input: expireEffectsInput,
    output: expireEffectsOutput
  })
  expireEffects(
    { effectStateIds, durationUpdates, reasonCode }: z.output<typeof expireEffectsInput>,
    session: SessionContext
  ): Promise<z.output<typeof expireEffectsOutput>> {
    return promiseTry(() => {
      assertNoDuplicateDurationUpdates(durationUpdates);

      return this.transaction.run(() => {
        const existingEffects = effectStateIds.map((effectStateId) =>
          this.getScopedEffectState(session, effectStateId)
        );
        const existingEffectsById = new Map(
          existingEffects.map((effect) => [effect.id, effect] as const)
        );
        const scopedDurationUpdates = durationUpdates.map((durationUpdate) => ({
          ...durationUpdate,
          effectStateId: this.getScopedEffectState(session, durationUpdate.effectStateId).id
        }));
        const visibilityEffects = Array.from(
          new Map(
            [
              ...existingEffects,
              ...scopedDurationUpdates.map((update) =>
                this.getScopedEffectState(session, update.effectStateId)
              )
            ].map((effect) => [effect.id, effect] as const)
          ).values()
        );
        const result = this.effectStateService.expireEffects(session, {
          effectStateIds,
          durationUpdates: scopedDurationUpdates,
          reasonCode
        });
        const expiredEffects = result.expiredEffectIds.map((effectStateId) => {
          const effect = existingEffectsById.get(effectStateId);

          if (!effect) {
            throw new Error(`Effect state not found: ${effectStateId}`);
          }

          return effect;
        });

        this.eventLog.append(
          session.sessionId,
          'effects_expired',
          {
            expiredEffectIds: result.expiredEffectIds,
            durationUpdates: result.durationUpdates,
            reasonCode: result.reasonCode,
            effects: expiredEffects.map((effect) => ({
              effectStateId: effect.id,
              subject: effect.subject,
              effectId: effect.effectId,
              beforeStatus: effect.status,
              afterStatus: 'expired',
              ...(effect.exclusiveSlotKey ? { exclusiveSlotKey: effect.exclusiveSlotKey } : {})
            }))
          },
          mostRestrictiveVisibility(visibilityEffects.map((effect) => effect.visibility)),
          session.turn
        );

        return result;
      });
    });
  }

  private getScopedEffectState(session: SessionContext, effectStateId: string) {
    const effect = this.runtimeSubjectEffects.get(effectStateId);

    if (!effect) {
      throw new Error(`Effect state not found: ${effectStateId}`);
    }

    assertScopedSubject(this.characterScope, session, effect.subject);
    return effect;
  }

  private applySubjectEffect(
    session: SessionContext,
    input: {
      subject: RuntimeSubjectRef;
      effectId: string;
      reasonCode: string;
      state?: Record<string, unknown>;
    }
  ): ApplyEffectResult {
    const { subject, effectId, reasonCode, state } = input;
    const metadata = session.turn;

    assertScopedSubject(this.characterScope, session, subject);

    const result = this.effectStateService.applyEffect(session, {
      subject,
      effectId,
      reasonCode,
      ...(state ? { state } : {})
    });
    const appliedEffect = this.getScopedEffectState(session, result.effectStateId);
    const supersededEffect = result.supersededEffectStateId
      ? this.getScopedEffectState(session, result.supersededEffectStateId)
      : null;
    const supersessionVisibility = supersededEffect
      ? mostRestrictiveVisibility([supersededEffect.visibility, result.visibility])
      : result.visibility;

    if (supersededEffect) {
      appendEffectStateChangedEvent({
        eventLog: this.eventLog,
        metadata,
        sessionId: session.sessionId,
        effectStateId: supersededEffect.id,
        subject: supersededEffect.subject,
        effectId: supersededEffect.effectId,
        changeKind: 'superseded',
        beforeStatus: 'active',
        afterStatus: 'superseded',
        exclusiveSlotKey: supersededEffect.exclusiveSlotKey,
        reasonCode: result.reasonCode,
        visibility: supersessionVisibility,
        source: 'runtime_tool',
        replacedByEffectStateId: result.effectStateId
      });
    }

    appendEffectStateChangedEvent({
      eventLog: this.eventLog,
      metadata,
      sessionId: session.sessionId,
      effectStateId: result.effectStateId,
      subject: result.subject,
      effectId: result.effectId,
      changeKind: 'applied',
      beforeStatus: null,
      afterStatus: result.status,
      exclusiveSlotKey: appliedEffect.exclusiveSlotKey,
      reasonCode: result.reasonCode,
      visibility: supersessionVisibility,
      source: 'runtime_tool',
      ...(result.supersededEffectStateId
        ? { supersededEffectStateId: result.supersededEffectStateId }
        : {})
    });

    return result;
  }

  private evaluateSubjectEffectExpiry(
    session: SessionContext,
    input: { subject: RuntimeSubjectRef; context: EffectExpiryContext }
  ): EffectExpiryEvaluation {
    assertScopedSubject(this.characterScope, session, input.subject);

    return this.effectStateService.evaluateEffectExpiry(input);
  }
}
