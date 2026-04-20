import { z } from 'zod';
import { safeJsonPointerPathSchema } from '../characters/json-pointer.js';
import { capabilityDeclarationSchema } from '../capabilities/types.js';
import type { CadenceDefinitionsDocument } from '../cadence/types.js';
import type { EffectsDocument, ResourcesDocument } from '../character-state/types.js';
import type { NarrativeDefinitionsDocument } from '../narrative-state/types.js';
import type { ResolutionProfile } from '../resolution/types.js';

export const characterMappingsSchema = z.object({
  displayName: safeJsonPointerPathSchema,
  summary: z.array(safeJsonPointerPathSchema).default([]),
  primaryTraits: z.array(safeJsonPointerPathSchema).default([]),
  resourcePaths: z.record(z.string(), safeJsonPointerPathSchema).default({})
}).strict();

const resolutionContractSchema = z.object({
  profiles: z.string().min(1)
}).strict();

const cadenceContractSchema = z.object({
  definitions: z.string().min(1)
}).strict();

const narrativeContractSchema = z.object({
  definitions: z.string().min(1)
}).strict();

const templatesContractSchema = z.object({
  characters: z.string().min(1)
}).strict();

export const characterContractSchema = z.object({
  creation: z.string().min(1),
  mappings: characterMappingsSchema
}).strict();

export const moduleManifestSchema = z
  .object({
    id: z.string().min(1),
    version: z.string().min(1),
    displayName: z.string().min(1),
    engineVersion: z.number().int().min(1),
    defaultLocale: z.string().min(2),
    supportedLocales: z.array(z.string().min(2)).min(1),
    schema: z.object({
      character: z.string().min(1),
      resources: z.string().min(1),
      effects: z.string().min(1)
    }).strict(),
    character: characterContractSchema,
    capabilities: capabilityDeclarationSchema.optional(),
    resolution: resolutionContractSchema.optional(),
    cadence: cadenceContractSchema.optional(),
    narrative: narrativeContractSchema.optional(),
    templates: templatesContractSchema.optional(),
    rules: z.array(z.string().min(1)).default([]),
    prompts: z.object({
      root: z.string().min(1)
    }).strict(),
    extensions: z.object({
      mode: z.enum(['declarative'])
    }).strict()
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
  });

export type ModuleManifest = z.infer<typeof moduleManifestSchema>;

export const moduleRuleSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  text: z.string().min(1)
}).strict();

export type ModuleRule = z.infer<typeof moduleRuleSchema>;

export type LoadedSystemModule = Omit<
  ModuleManifest,
  'character' | 'resolution' | 'cadence' | 'narrative' | 'templates' | 'rules'
> & {
  rootDir: string;
  promptsRoot: string;
  character: {
    schemaPath: string;
    creationPath: string;
    mappings: z.infer<typeof characterMappingsSchema>;
  };
  templates?: {
    charactersRoot: string;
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
  rules: ModuleRule[];
};

export const rawModuleManifestSchema = z
  .object({
    id: z.string().min(1),
    version: z.string().min(1),
    displayName: z.string().min(1),
    engineVersion: z.number().int().min(1),
    defaultLocale: z.string().min(2),
    supportedLocales: z.array(z.string().min(2)).min(1),
    schema: z.object({
      character: z.string().min(1),
      resources: z.string().min(1),
      effects: z.string().min(1)
    }).strict(),
    character: z.object({
      creation: z.string().min(1),
      mappings: characterMappingsSchema
    }).strict(),
    capabilities: capabilityDeclarationSchema.optional(),
    resolution: resolutionContractSchema.optional(),
    cadence: cadenceContractSchema.optional(),
    narrative: narrativeContractSchema.optional(),
    templates: templatesContractSchema.optional(),
    rules: z.array(z.string().min(1)).default([]),
    prompts: z.object({
      root: z.string().min(1)
    }).strict(),
    extensions: z.object({
      mode: z.string().min(1)
    }).strict()
  })
  .strict();
