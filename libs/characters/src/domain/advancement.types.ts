import { z } from 'zod';
import { safeJsonPointerPathSchema } from '@storywarden/shared/util';
import { packScopedRefSchema } from '@storywarden/shared/domain';

const definitionIdSchema = z.string().trim().min(1);

export const advancementDerivedActorStateConfigSchema = z
  .object({
    canonicalAdvancementPath: safeJsonPointerPathSchema
  })
  .strict();

export type AdvancementDerivedActorStateConfig = z.infer<
  typeof advancementDerivedActorStateConfigSchema
>;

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
          code: 'custom',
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

/** One character's compiled advancement state and derived output document. */
export type CharacterDerivedStateRecord = {
  characterId: string;
  advancementState: AdvancementState;
  document: DerivedOutputDocument;
};
