import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import * as z from 'zod';
import { visibilitySchema, type SessionContext } from '@storywarden/shared/domain';
import {
  nonEmptyStringInputSchema,
  runtimeSubjectRefOutputSchema,
  stringOrIntIdInputSchema,
  Tool
} from '@storywarden/core/mcp';
import { ApplyEffectCommand } from '../../application/commands/apply-effect.command';
import { ExpireEffectsCommand } from '../../application/commands/expire-effects.command';
import { RemoveEffectCommand } from '../../application/commands/remove-effect.command';
import { EvaluateEffectExpiryQuery } from '../../application/queries/evaluate-effect-expiry.query';
import { characterSubject } from '../../application/runtime-subjects';
import type { RuntimeDuration } from '../../domain/runtime-subject-state.types';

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

/**
 * The tools that apply, remove and expire the live runtime effects of a character in the campaign's
 * character scope: each change is a command, which logs it, and the expiry evaluation a query.
 */
@Injectable()
export class EffectTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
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
    return this.commandBus.execute(
      new ApplyEffectCommand(session, {
        subject: characterSubject(characterId),
        effectId,
        reasonCode,
        ...(state ? { state } : {})
      })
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
    return this.commandBus.execute(new RemoveEffectCommand(session, { effectStateId, reasonCode }));
  }

  @Tool({
    name: 'evaluate_effect_expiry',
    description: 'Evaluate which active effects should expire for a progression context.',
    input: evaluateEffectExpiryInput,
    output: evaluateEffectExpiryOutput,
    readOnly: true
  })
  evaluateEffectExpiry(
    { characterId, context }: z.output<typeof evaluateEffectExpiryInput>,
    session: SessionContext
  ): Promise<z.output<typeof evaluateEffectExpiryOutput>> {
    return this.queryBus.execute(
      new EvaluateEffectExpiryQuery(session, { subject: characterSubject(characterId), context })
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
    return this.commandBus.execute(
      new ExpireEffectsCommand(session, { effectStateIds, durationUpdates, reasonCode })
    );
  }
}
