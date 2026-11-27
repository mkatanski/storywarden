import { z } from 'zod';
import { safeJsonPointerPathSchema } from '#shared/json-pointer.js';
import { packScopedRefSchema, type PackScopedRef } from '#domains/rules/index.js';

const definitionIdSchema = z.string().trim().min(1);

export const advancementDerivedActorStateConfigSchema = z
  .object({
    canonicalAdvancementPath: safeJsonPointerPathSchema
  })
  .strict();

export type AdvancementDerivedActorStateConfig = z.infer<
  typeof advancementDerivedActorStateConfigSchema
>;

export type ProviderAdvancementTrackView = {
  trackId: string;
  trackRef: PackScopedRef;
  rank?: number;
  selections: PackScopedRef[];
  breakpointIds: string[];
};

export type ProviderAdvancementView = {
  tracks: ProviderAdvancementTrackView[];
};

export type CompiledCharacterDerivedState = {
  advancementState: AdvancementState;
  providerAdvancementView: ProviderAdvancementView;
  document: DerivedOutputDocument;
  derivedCacheView: Record<string, unknown>;
};

export type DerivedRuntimeCollectionItemView = {
  itemRef: PackScopedRef;
  location: string;
  assignmentKey?: string;
};

export type DerivedRuntimeCollectionsView = {
  ownedItems: DerivedRuntimeCollectionItemView[];
  preparedPowerRefs: PackScopedRef[];
};

/**
 * A lookup as callers hold it: an object whose shape only the provider it is meant for knows.
 * The provider checks it with its `lookupSchema` before compiling.
 */
export type AdvancementDerivedStateLookup = Record<string, unknown>;

export type AdvancementDerivedStateCompileInput<TLookup> = {
  characterId: string;
  sheetVersion: number;
  moduleSheet: Record<string, unknown>;
  runtimeCollections?: DerivedRuntimeCollectionsView;
  config: AdvancementDerivedActorStateConfig;
  lookup: TLookup;
};

/**
 * A deterministic provider that compiles a character's advancement into derived state.
 * `TLookup` is the surface it reads authored rules data through; `lookupSchema` checks that a
 * caller-supplied lookup has that shape.
 */
export type AdvancementDerivedStateProvider<TLookup extends AdvancementDerivedStateLookup> = {
  id: string;
  version: string;
  lookupSchema: z.ZodType<TLookup>;
  createDefaultLookup?: () => TLookup;
  compile: (input: AdvancementDerivedStateCompileInput<TLookup>) => CompiledCharacterDerivedState;
};

/**
 * A provider as the registry and the derived-state service hold it: its lookup type is erased,
 * and `compile` checks the lookup it is given (see `withLookupCheck`).
 */
export type RegisteredAdvancementDerivedStateProvider = {
  id: string;
  version: string;
  createDefaultLookup?: () => AdvancementDerivedStateLookup;
  compile: (
    input: AdvancementDerivedStateCompileInput<AdvancementDerivedStateLookup>
  ) => CompiledCharacterDerivedState;
};

/**
 * The advancement-derived-state providers an app ships, keyed by provider id. The app assembles
 * it where it is wired and passes it to module validation and to the derived-state service.
 */
export type AdvancementDerivedStateProviderRegistry = Readonly<
  Partial<Record<string, RegisteredAdvancementDerivedStateProvider>>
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
