import { z } from 'zod';
import type { AdvancementDerivedActorStateConfig } from '../advancement-derived-state/types.js';
import { safeJsonPointerPathSchema } from '../characters/json-pointer.js';
import { capabilityDeclarationSchema } from '../capabilities/types.js';
import type { CadenceDefinitionsDocument } from '../cadence/types.js';
import type { EffectsDocument, ResourcesDocument } from '../character-state/types.js';
import type { NarrativeDefinitionsDocument } from '../narrative-state/types.js';
import type { ResolutionProfile } from '../resolution/types.js';
import {
  compendiumDefinitionsDocumentSchema,
  compendiumRecordSchema,
  playBundleRecipeSchema,
  rulesSectionSchema,
  sourceCatalogDocumentSchema
} from '../rules/types.js';

export const characterMappingsSchema = z
  .object({
    displayName: safeJsonPointerPathSchema,
    summary: z.array(safeJsonPointerPathSchema).default([]),
    primaryTraits: z.array(safeJsonPointerPathSchema).default([]),
    resourcePaths: z.record(z.string(), safeJsonPointerPathSchema).default({})
  })
  .strict();

const runtimeCollectionItemSeedSchema = z
  .object({
    path: safeJsonPointerPathSchema,
    kind: z.string().min(1),
    location: z.enum(['carried', 'equipped', 'assigned']),
    assignmentKey: z.string().min(1).optional()
  })
  .strict();

const runtimeCollectionPreparedPowerSeedSchema = z
  .object({
    path: safeJsonPointerPathSchema,
    kind: z.string().min(1)
  })
  .strict();

export const characterRuntimeCollectionsSchema = z
  .object({
    itemSeeds: z.array(runtimeCollectionItemSeedSchema).default([]),
    preparedPowerSeeds: z.array(runtimeCollectionPreparedPowerSeedSchema).default([])
  })
  .strict();

const resolutionContractSchema = z
  .object({
    profiles: z.string().min(1)
  })
  .strict();

const cadenceContractSchema = z
  .object({
    definitions: z.string().min(1)
  })
  .strict();

const narrativeContractSchema = z
  .object({
    definitions: z.string().min(1)
  })
  .strict();

const templatesContractSchema = z
  .object({
    characters: z.string().min(1)
  })
  .strict();

const compendiumContractSchema = z
  .object({
    definitions: z.string().trim().min(1),
    sources: z.string().trim().min(1),
    records: z.array(z.string().trim().min(1)).min(1),
    recipes: z.string().trim().min(1)
  })
  .strict();

function validateRulesCompendiumCapabilityContract(
  manifest: {
    capabilities?: z.infer<typeof capabilityDeclarationSchema>;
    compendium?: z.infer<typeof compendiumContractSchema>;
  },
  ctx: z.RefinementCtx
) {
  const declaredFamilies = new Set(manifest.capabilities?.families ?? []);
  const hasCompendium = manifest.compendium !== undefined;
  const declaresRulesCompendiumAccess = declaredFamilies.has('rules_compendium_access');

  if (hasCompendium && !declaresRulesCompendiumAccess) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['compendium'],
      message: 'compendium requires capabilities.families to include "rules_compendium_access"'
    });
  }

  if (!hasCompendium && declaresRulesCompendiumAccess) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['capabilities', 'families'],
      message: 'rules_compendium_access requires a compendium block'
    });
  }
}

export const characterContractSchema = z
  .object({
    creation: z.string().min(1),
    mappings: characterMappingsSchema,
    runtimeCollections: characterRuntimeCollectionsSchema.optional()
  })
  .strict();

export const moduleManifestSchema = z
  .object({
    id: z.string().min(1),
    version: z.string().min(1),
    displayName: z.string().min(1),
    engineVersion: z.number().int().min(1),
    defaultLocale: z.string().min(2),
    supportedLocales: z.array(z.string().min(2)).min(1),
    schema: z
      .object({
        character: z.string().min(1),
        resources: z.string().min(1),
        effects: z.string().min(1)
      })
      .strict(),
    character: characterContractSchema,
    capabilities: capabilityDeclarationSchema.optional(),
    resolution: resolutionContractSchema.optional(),
    cadence: cadenceContractSchema.optional(),
    narrative: narrativeContractSchema.optional(),
    templates: templatesContractSchema.optional(),
    compendium: compendiumContractSchema.optional(),
    rules: z.array(z.string().min(1)).default([]),
    prompts: z
      .object({
        root: z.string().min(1)
      })
      .strict(),
    extensions: z
      .object({
        mode: z.enum(['declarative'])
      })
      .strict()
  })
  .strict()
  .superRefine((manifest, ctx) => {
    if (!manifest.supportedLocales.includes(manifest.defaultLocale)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['defaultLocale'],
        message: 'defaultLocale must be included in supportedLocales'
      });
    }

    validateRulesCompendiumCapabilityContract(manifest, ctx);
  });

export type ModuleManifest = z.infer<typeof moduleManifestSchema>;

export const moduleRuleSchema = rulesSectionSchema;

export type ModuleRule = z.infer<typeof moduleRuleSchema>;

export type LoadedSystemModule = Omit<
  ModuleManifest,
  'character' | 'resolution' | 'cadence' | 'narrative' | 'templates' | 'compendium' | 'rules'
> & {
  rootDir: string;
  promptsRoot: string;
  character: {
    schemaPath: string;
    creationPath: string;
    mappings: z.infer<typeof characterMappingsSchema>;
    runtimeCollections?: z.infer<typeof characterRuntimeCollectionsSchema>;
  };
  templates?: {
    charactersRoot: string;
  };
  advancementDerivedActorState?: {
    provider: string;
    configPath: string;
    config: AdvancementDerivedActorStateConfig;
  };
  resources: ResourcesDocument;
  effects: EffectsDocument;
  resolution?: {
    profilesPath: string;
    profiles: ResolutionProfile[];
  };
  cadence?: {
    definitionsPath: string;
    definitions: CadenceDefinitionsDocument;
  };
  narrative?: {
    definitionsPath: string;
    definitions: NarrativeDefinitionsDocument;
  };
  compendium?: {
    definitionsPath: string;
    sourcesPath: string;
    recipePath: string;
    recordPaths: string[];
    definitions: z.infer<typeof compendiumDefinitionsDocumentSchema>;
    sources: z.infer<typeof sourceCatalogDocumentSchema>;
    records: z.infer<typeof compendiumRecordSchema>[];
    recipes: z.infer<typeof playBundleRecipeSchema>[];
  };
  rules: z.infer<typeof rulesSectionSchema>[];
};

export const rawModuleManifestSchema = z
  .object({
    id: z.string().min(1),
    version: z.string().min(1),
    displayName: z.string().min(1),
    engineVersion: z.number().int().min(1),
    defaultLocale: z.string().min(2),
    supportedLocales: z.array(z.string().min(2)).min(1),
    schema: z
      .object({
        character: z.string().min(1),
        resources: z.string().min(1),
        effects: z.string().min(1)
      })
      .strict(),
    character: z
      .object({
        creation: z.string().min(1),
        mappings: characterMappingsSchema,
        runtimeCollections: characterRuntimeCollectionsSchema.optional()
      })
      .strict(),
    capabilities: capabilityDeclarationSchema.optional(),
    resolution: resolutionContractSchema.optional(),
    cadence: cadenceContractSchema.optional(),
    narrative: narrativeContractSchema.optional(),
    templates: templatesContractSchema.optional(),
    compendium: compendiumContractSchema.optional(),
    rules: z.array(z.string().min(1)).default([]),
    prompts: z
      .object({
        root: z.string().min(1)
      })
      .strict(),
    extensions: z
      .object({
        mode: z.string().min(1)
      })
      .strict()
  })
  .strict()
  .superRefine((manifest, ctx) => {
    validateRulesCompendiumCapabilityContract(manifest, ctx);
  });
