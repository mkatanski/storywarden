import { z } from 'zod';
import { safeJsonPointerPathSchema } from '@storywarden/shared/util';
import { visibilitySchema } from '@storywarden/shared/domain';

const definitionIdSchema = z.string().trim().min(1);

const fixedNumericSourceSchema = z
  .object({
    kind: z.literal('fixed'),
    value: z.number().int().min(0)
  })
  .strict();

const characterPointerNumericSourceSchema = z
  .object({
    kind: z.literal('character_pointer'),
    source: z.enum(['module_sheet', 'derived_cache']),
    path: safeJsonPointerPathSchema,
    default: z.number().int().min(0).optional()
  })
  .strict();

export const resourceNumericSourceSchema = z.union([
  fixedNumericSourceSchema,
  characterPointerNumericSourceSchema
]);

const restoreToMaxRecoveryChangeSchema = z
  .object({
    resourceId: definitionIdSchema,
    mode: z.literal('restore_to_max')
  })
  .strict();

const restoreByAmountRecoveryChangeSchema = z
  .object({
    resourceId: definitionIdSchema,
    mode: z.literal('restore_by_amount'),
    amount: z.number().int().min(0)
  })
  .strict();

const setToValueRecoveryChangeSchema = z
  .object({
    resourceId: definitionIdSchema,
    mode: z.literal('set_to_value'),
    value: z.number().int().min(0)
  })
  .strict();

export const recoveryResourceChangeSchema = z.discriminatedUnion('mode', [
  restoreToMaxRecoveryChangeSchema,
  restoreByAmountRecoveryChangeSchema,
  setToValueRecoveryChangeSchema
]);

export const recoveryEffectChangeSchema = z
  .object({
    effectId: definitionIdSchema,
    mode: z.literal('remove_active')
  })
  .strict();

export const resourceDefinitionSchema = z
  .object({
    id: definitionIdSchema,
    visibility: visibilitySchema.default('public'),
    initialValue: resourceNumericSourceSchema,
    maxValue: resourceNumericSourceSchema
  })
  .strict();

export const recoveryDefinitionSchema = z
  .object({
    id: definitionIdSchema,
    requirements: z
      .object({
        minimumElapsed: z
          .object({
            unit: z.string().min(1),
            amount: z.number().int().min(1)
          })
          .strict(),
        interruptionsInvalidate: z.boolean().default(false)
      })
      .strict(),
    resourceChanges: z.array(recoveryResourceChangeSchema).default([]),
    effectChanges: z.array(recoveryEffectChangeSchema).default([])
  })
  .strict();

export const resourcesDocumentSchema = z
  .object({
    resources: z.array(resourceDefinitionSchema),
    recoveries: z.array(recoveryDefinitionSchema).default([])
  })
  .strict();

export const durationDefinitionSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('indefinite')
    })
    .strict(),
  z
    .object({
      kind: z.literal('elapsed_time'),
      unit: z.string().min(1),
      amount: z.number().int().min(1)
    })
    .strict(),
  z
    .object({
      kind: z.literal('step_count'),
      counter: z.string().min(1),
      amount: z.number().int().min(1)
    })
    .strict(),
  z
    .object({
      kind: z.literal('until_recovery'),
      recoveryId: definitionIdSchema
    })
    .strict()
]);

export const effectDefinitionSchema = z
  .object({
    id: definitionIdSchema,
    visibility: visibilitySchema.default('public'),
    exclusiveSlotKey: definitionIdSchema.optional(),
    exclusiveBehavior: z.enum(['supersede', 'reject']).default('reject'),
    duration: durationDefinitionSchema.default({ kind: 'indefinite' })
  })
  .strict();

export const effectsDocumentSchema = z
  .object({
    effects: z.array(effectDefinitionSchema)
  })
  .strict();

export type ResourceNumericSource = z.infer<typeof resourceNumericSourceSchema>;
export type RecoveryResourceChange = z.infer<typeof recoveryResourceChangeSchema>;
export type RecoveryEffectChange = z.infer<typeof recoveryEffectChangeSchema>;
export type ResourceDefinition = z.infer<typeof resourceDefinitionSchema>;
export type RecoveryDefinition = z.infer<typeof recoveryDefinitionSchema>;
export type ResourcesDocument = z.infer<typeof resourcesDocumentSchema>;
export type EffectDurationDefinition = z.infer<typeof durationDefinitionSchema>;
export type EffectDefinition = z.infer<typeof effectDefinitionSchema>;
export type EffectsDocument = z.infer<typeof effectsDocumentSchema>;
