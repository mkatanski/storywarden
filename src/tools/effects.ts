import * as z from 'zod';
import { visibilitySchema } from '../audit/types.js';
import type {
  ApplyEffectResult,
  EffectExpiryContext,
  EffectExpiryEvaluation,
  RuntimeDuration
} from '../character-state/effect-state-service.js';
import { promiseTry } from '../core/promise-try.js';
import type { RuntimeSubjectRef } from '../runtime-subjects/types.js';
import type { ToolContext } from './context.js';
import { defineTool, type Tool } from './define-tool.js';
import { nonEmptyStringInputSchema, stringOrIntIdInputSchema } from './schemas.js';
import { characterSubject, withCharacterId } from './support/character-subject.js';
import {
  aggregateRuntimeEventVisibility,
  appendEffectStateChangedEvent,
  runtimeSubjectAuditFields
} from './support/runtime-events.js';
import { assertScopedSubject } from './support/scope.js';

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
  characterId: z.string().min(1),
  changeKind: z.literal('applied'),
  status: z.literal('active'),
  reasonCode: z.string().min(1),
  visibility: visibilitySchema,
  supersededEffectStateId: z.string().min(1).optional()
});

export const removeEffectResultSchema = z.object({
  effectStateId: z.string().min(1),
  effectId: z.string().min(1),
  characterId: z.string().min(1),
  changeKind: z.literal('removed'),
  reasonCode: z.string().min(1),
  visibility: visibilitySchema
});

const durationUpdateOutputSchema = z.object({
  effectStateId: z.string().min(1),
  duration: runtimeDurationOutputSchema
});

/** Reads only what it needs from values that may have failed other checks. */
function findDuplicateEffectStateId(durationUpdates: readonly unknown[]): string | undefined {
  const seen = new Set<string>();

  for (const update of durationUpdates) {
    if (typeof update !== 'object' || update === null || !('effectStateId' in update)) {
      continue;
    }

    const { effectStateId } = update;

    if (typeof effectStateId !== 'string') {
      continue;
    }

    if (seen.has(effectStateId)) {
      return effectStateId;
    }

    seen.add(effectStateId);
  }

  return undefined;
}

function describeDuplicateEffectStateId(durationUpdates: unknown): string {
  return Array.isArray(durationUpdates) ? (findDuplicateEffectStateId(durationUpdates) ?? '') : '';
}

/**
 * The duplicate check runs even when a later duration payload is invalid (`when`), so a duplicate
 * update is reported instead of being hidden behind a payload error.
 */
const durationUpdatesInputSchema = z
  .array(
    z.object({
      effectStateId: nonEmptyStringInputSchema,
      duration: runtimeDurationInputSchema
    })
  )
  .refine((durationUpdates) => findDuplicateEffectStateId(durationUpdates) === undefined, {
    when: () => true,
    error: (issue) =>
      `Duplicate duration update for effect state ${describeDuplicateEffectStateId(issue.input)}`
  });

function getScopedEffectState(ctx: ToolContext, effectStateId: string) {
  const effect = ctx.effectRepo.get(effectStateId);

  if (!effect) {
    throw new Error(`Effect state not found: ${effectStateId}`);
  }

  assertScopedSubject(ctx, effect.subject);
  return effect;
}

export function applySubjectEffect(
  ctx: ToolContext,
  input: {
    subject: RuntimeSubjectRef;
    effectId: string;
    reasonCode: string;
    state?: Record<string, unknown>;
  }
): ApplyEffectResult {
  const { subject, effectId, reasonCode, state } = input;
  const metadata = ctx.getEventMetadata();

  assertScopedSubject(ctx, subject);

  const result = ctx.effectStateService.applyEffect({
    subject,
    effectId,
    reasonCode,
    ...(state ? { state } : {})
  });
  const appliedEffect = getScopedEffectState(ctx, result.effectStateId);
  const supersededEffect = result.supersededEffectStateId
    ? getScopedEffectState(ctx, result.supersededEffectStateId)
    : null;
  const supersessionVisibility = supersededEffect
    ? aggregateRuntimeEventVisibility([supersededEffect.visibility, result.visibility])
    : result.visibility;

  if (supersededEffect) {
    appendEffectStateChangedEvent({
      eventLog: ctx.eventLog,
      metadata,
      sessionId: ctx.sessionId,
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
    eventLog: ctx.eventLog,
    metadata,
    sessionId: ctx.sessionId,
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

export function evaluateSubjectEffectExpiry(
  ctx: ToolContext,
  input: { subject: RuntimeSubjectRef; context: EffectExpiryContext }
): EffectExpiryEvaluation {
  assertScopedSubject(ctx, input.subject);

  return ctx.effectStateService.evaluateEffectExpiry(input);
}

export const effectTools: readonly Tool[] = [
  defineTool({
    name: 'apply_effect',
    description: 'Apply a live runtime effect to a character.',
    input: z.object({
      characterId: nonEmptyStringInputSchema,
      effectId: nonEmptyStringInputSchema,
      reasonCode: nonEmptyStringInputSchema,
      state: z.record(z.string(), z.unknown()).optional()
    }),
    output: applyEffectResultSchema,
    handler: ({ characterId, effectId, reasonCode, state }, ctx) =>
      promiseTry(() =>
        withCharacterId(
          ctx.transaction(() =>
            applySubjectEffect(ctx, {
              subject: characterSubject(characterId),
              effectId,
              reasonCode,
              ...(state ? { state } : {})
            })
          ),
          characterId
        )
      )
  }),
  defineTool({
    name: 'remove_effect',
    description: 'Remove one active runtime effect.',
    input: z.object({
      effectStateId: stringOrIntIdInputSchema,
      reasonCode: nonEmptyStringInputSchema
    }),
    output: removeEffectResultSchema,
    handler: ({ effectStateId, reasonCode }, ctx) =>
      promiseTry(() => {
        const result = ctx.transaction(() => {
          const metadata = ctx.getEventMetadata();
          const existingEffect = getScopedEffectState(ctx, effectStateId);
          const removed = ctx.effectStateService.removeEffect({ effectStateId, reasonCode });

          appendEffectStateChangedEvent({
            eventLog: ctx.eventLog,
            metadata,
            sessionId: ctx.sessionId,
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
        });
        const { characterId } = result;

        if (characterId === undefined) {
          throw new Error(`Effect state ${effectStateId} does not belong to a character`);
        }

        return withCharacterId(result, characterId);
      })
  }),
  defineTool({
    name: 'evaluate_effect_expiry',
    description: 'Evaluate which active effects should expire for a progression context.',
    input: z.object({
      characterId: nonEmptyStringInputSchema,
      context: effectExpiryContextInputSchema
    }),
    output: z.object({
      expiringEffectIds: z.array(z.string().min(1)),
      durationUpdates: z.array(durationUpdateOutputSchema)
    }),
    handler: ({ characterId, context }, ctx) =>
      promiseTry(() =>
        evaluateSubjectEffectExpiry(ctx, { subject: characterSubject(characterId), context })
      )
  }),
  defineTool({
    name: 'expire_effects',
    description: 'Commit effect expiry and duration updates after evaluation.',
    input: z.object({
      effectStateIds: z.array(stringOrIntIdInputSchema),
      durationUpdates: durationUpdatesInputSchema,
      reasonCode: nonEmptyStringInputSchema
    }),
    output: z.object({
      expiredEffectIds: z.array(z.string().min(1)),
      durationUpdates: z.array(durationUpdateOutputSchema),
      reasonCode: z.string().min(1)
    }),
    handler: ({ effectStateIds, durationUpdates, reasonCode }, ctx) =>
      promiseTry(() =>
        ctx.transaction(() => {
          const metadata = ctx.getEventMetadata();
          const existingEffects = effectStateIds.map((effectStateId) =>
            getScopedEffectState(ctx, effectStateId)
          );
          const existingEffectsById = new Map(
            existingEffects.map((effect) => [effect.id, effect] as const)
          );
          const scopedDurationUpdates = durationUpdates.map((durationUpdate) => ({
            ...durationUpdate,
            effectStateId: getScopedEffectState(ctx, durationUpdate.effectStateId).id
          }));
          const visibilityEffects = Array.from(
            new Map(
              [
                ...existingEffects,
                ...scopedDurationUpdates.map((update) =>
                  getScopedEffectState(ctx, update.effectStateId)
                )
              ].map((effect) => [effect.id, effect] as const)
            ).values()
          );
          const result = ctx.effectStateService.expireEffects({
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

          ctx.eventLog.append(
            ctx.sessionId,
            'effects_expired',
            {
              expiredEffectIds: result.expiredEffectIds,
              durationUpdates: result.durationUpdates,
              reasonCode: result.reasonCode,
              effects: expiredEffects.map((effect) => ({
                effectStateId: effect.id,
                ...runtimeSubjectAuditFields(effect.subject),
                effectId: effect.effectId,
                beforeStatus: effect.status,
                afterStatus: 'expired',
                ...(effect.exclusiveSlotKey ? { exclusiveSlotKey: effect.exclusiveSlotKey } : {})
              }))
            },
            aggregateRuntimeEventVisibility(visibilityEffects.map((effect) => effect.visibility)),
            metadata
          );

          return result;
        })
      )
  })
];
