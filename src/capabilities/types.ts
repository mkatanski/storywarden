import { z } from 'zod';

const definitionIdSchema = z.string().trim().min(1);

export const capabilityFamilyIdSchema = z.enum([
  'rules_compendium_access',
  'advancement_derived_actor_state',
  'owned_runtime_collections',
  'entity_instantiation'
]);

export type CapabilityFamilyId = z.infer<typeof capabilityFamilyIdSchema>;

export const advancementDerivedActorStateCapabilitySchema = z
  .object({
    provider: definitionIdSchema,
    config: z.string().trim().min(1)
  })
  .strict();

export const capabilityDeclarationSchema = z
  .object({
    families: z.array(capabilityFamilyIdSchema).default([]),
    advancementDerivedActorState:
      advancementDerivedActorStateCapabilitySchema.optional()
  })
  .strict()
  .superRefine((input, ctx) => {
    const seen = new Set<CapabilityFamilyId>();

    for (const [index, family] of input.families.entries()) {
      if (seen.has(family)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['families', index],
          message: `Duplicate capability family id: ${family}`
        });
        continue;
      }

      seen.add(family);
    }

    const hasFamily = seen.has('advancement_derived_actor_state');

    if (input.advancementDerivedActorState && !hasFamily) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['advancementDerivedActorState'],
        message:
          'advancementDerivedActorState requires the advancement_derived_actor_state family'
      });
    }

    if (hasFamily && !input.advancementDerivedActorState) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['advancementDerivedActorState'],
        message:
          'advancement_derived_actor_state requires advancementDerivedActorState config'
      });
    }
  });

export type CapabilityDeclaration = z.infer<typeof capabilityDeclarationSchema>;

export const packScopedRefSchema = z
  .object({
    kind: definitionIdSchema,
    id: definitionIdSchema
  })
  .strict();

export type PackScopedRef = z.infer<typeof packScopedRefSchema>;

export const advancementTrackStateSchema = z
  .object({
    trackId: definitionIdSchema,
    rank: z.number().int().min(0).optional(),
    selections: z.array(packScopedRefSchema).default([]),
    breakpointIds: z.array(definitionIdSchema).default([])
  })
  .strict();

export const advancementStateSchema = z
  .object({
    tracks: z.array(advancementTrackStateSchema).default([])
  })
  .strict();

export type AdvancementTrackState = z.infer<typeof advancementTrackStateSchema>;
export type AdvancementState = z.infer<typeof advancementStateSchema>;

const numericDerivedOutputSchema = z
  .object({
    kind: z.literal('numeric_value'),
    id: definitionIdSchema,
    value: z.number()
  })
  .strict();

const resourceCeilingOutputSchema = z
  .object({
    kind: z.literal('resource_ceiling'),
    id: definitionIdSchema,
    value: z.number().int().min(0)
  })
  .strict();

const accessRefOutputSchema = z
  .object({
    kind: z.literal('access_ref'),
    id: definitionIdSchema,
    ref: packScopedRefSchema
  })
  .strict();

const flagOutputSchema = z
  .object({
    kind: z.literal('flag'),
    id: definitionIdSchema,
    value: z.boolean()
  })
  .strict();

export const derivedOutputSchema = z.discriminatedUnion('kind', [
  numericDerivedOutputSchema,
  resourceCeilingOutputSchema,
  accessRefOutputSchema,
  flagOutputSchema
]);

export const derivedOutputDocumentSchema = z
  .object({
    providerId: definitionIdSchema,
    providerVersion: z.string().trim().min(1),
    sourceSheetVersion: z.number().int().min(1),
    compiledAt: z.string().trim().min(1),
    outputs: z.array(derivedOutputSchema).default([])
  })
  .strict()
  .superRefine((document, ctx) => {
    const seen = new Map<string, Set<DerivedOutput['kind']>>();

    document.outputs.forEach((output, index) => {
      const seenKinds = seen.get(output.id);

      if (seenKinds) {
        if (output.kind === 'access_ref' && seenKinds.size === 1 && seenKinds.has('access_ref')) {
          seenKinds.add(output.kind);
          return;
        }

        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['outputs', index, 'id'],
          message: `Duplicate derived output id: ${output.id}`
        });
        return;
      }

      seen.set(output.id, new Set([output.kind]));
    });
  });

export type DerivedOutput = z.infer<typeof derivedOutputSchema>;
export type DerivedOutputDocument = z.infer<typeof derivedOutputDocumentSchema>;

export const entityBlueprintRefSchema = packScopedRefSchema;
export type EntityBlueprintRef = PackScopedRef;
