# Rules And Compendium Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the Phase 1 rules-and-compendium foundation by extending pack-scoped rules indexing into validated rules-section metadata, normalized compendium records, relationship traversal, and recipe-driven play-bundle assembly exposed through deterministic GM tools.

**Architecture:** Keep the current `src/rules/` service boundary as the canonical retrieval seam and extend it rather than inventing a separate D&D runtime. Add one explicit `compendium` block to `module.yaml`, validate and load authored data through the existing contained-path module pipeline, persist indexed retrieval surfaces in SQLite, and expose exact lookup, search, relationship traversal, and bundle assembly through the existing tool registry and persistent registry.

**Tech Stack:** TypeScript, Node.js 22, `zod`, `yaml`, `ajv`, `better-sqlite3`, SQLite FTS5, `vitest`, existing module loader, existing deterministic tool registry, existing GM runtime integration

---

## Scope Check

This plan implements one cohesive Phase 1 slice:

- shared rules-and-compendium contract types
- `module.yaml` contract support for authored compendium data
- strict module validation for rules metadata, compendium records, sources, relationships, and recipes
- SQLite indexing for exact lookup, text search, scalar facet filtering, and relationship traversal
- recipe-driven play-bundle assembly
- deterministic GM tool surfaces for compendium lookup and play bundles
- one real fixture module update in `systems/example-fantasy/0.2.0/`

It intentionally stops before:

- D&D module implementation under `systems/dnd5e-basic/`
- advancement/runtime collection/entity instantiation implementation beyond stable refs
- vector retrieval
- plugin or hybrid module execution
- arbitrary search over record bodies
- expanding the default context packet to include full compendium payloads

## Concrete Decisions Locked By This Plan

- Use one new manifest block:

```yaml
compendium:
  definitions: compendium/definitions.yaml
  sources: compendium/sources.yaml
  records:
    - compendium/records.yaml
  recipes: compendium/recipes.yaml
```

- Keep `rules:` as the existing top-level list of rules-section files, but expand each rules file from `{ id, title, text }` into the richer rules-section envelope.
- Keep cross-record facts authoritative in `relationships`; do not implement ref-valued facets.
- Allow `PackScopedRef.kind` to point at cross-family stable module definition kinds such as `effect`, but only through explicit authored refs and validation.
- Expose these deterministic GM tools in this epic:
  - `lookup_rules`
  - `get_compendium_entry`
  - `search_compendium`
  - `get_related_compendium`
  - `build_play_rules_bundle`

## File Map

### Shared rules and compendium contracts

- Create: `src/rules/types.ts`
- Create: `tests/rules/types.test.ts`
- Modify: `src/modules/types.ts`

### Module loading and authoring validation

- Create: `src/rules/definition-loader.ts`
- Modify: `src/modules/validation.ts`
- Modify: `src/rules/rules-pack.ts`
- Modify: `tests/modules/module-loader.test.ts`
- Modify: `tests/modules/module-check.test.ts`

### Indexed retrieval and bundle assembly

- Create: `src/db/migrations/0015_rules_compendium_foundation.sql`
- Modify: `src/rules/rules-service.ts`
- Modify: `tests/rules/rules-service.test.ts`

### GM tool and runtime integration

- Modify: `src/engine/tool-registry.ts`
- Modify: `src/engine/persistent-tool-registry.ts`
- Modify: `src/app/bootstrap.ts`
- Modify: `src/gm/instructions.ts`
- Modify: `tests/engine/tool-registry.test.ts`
- Modify: `tests/engine/persistent-tool-registry.test.ts`
- Modify: `tests/app/live-session.test.ts`
- Modify: `tests/gm/codex-gm.test.ts`

### Fixture module and docs

- Modify: `systems/example-fantasy/0.2.0/module.yaml`
- Create: `systems/example-fantasy/0.2.0/compendium/definitions.yaml`
- Create: `systems/example-fantasy/0.2.0/compendium/sources.yaml`
- Create: `systems/example-fantasy/0.2.0/compendium/records.yaml`
- Create: `systems/example-fantasy/0.2.0/compendium/recipes.yaml`
- Modify: `systems/example-fantasy/0.2.0/rules/ability_checks.yaml`
- Modify: `systems/example-fantasy/0.2.0/rules/initiative.yaml`
- Modify: `README.md`
- Modify: `docs/current-state.md`

## Task 1: Add Shared Rules-And-Compendium Contract Schemas

**Files:**
- Create: `src/rules/types.ts`
- Create: `tests/rules/types.test.ts`
- Modify: `src/modules/types.ts`

- [ ] **Step 1: Write the failing schema tests**

Create `tests/rules/types.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  compendiumDefinitionsDocumentSchema,
  compendiumRecordSchema,
  facetValueSchema,
  playBundleRecipeDocumentSchema,
  rulesSectionSchema
} from '../../src/rules/types.js';

describe('rules and compendium schemas', () => {
  it('accepts scalar facet values and rejects ref-valued facets', () => {
    expect(facetValueSchema.parse({
      key: 'level',
      type: 'number',
      value: 1
    })).toEqual({
      key: 'level',
      type: 'number',
      value: 1
    });

    expect(() =>
      facetValueSchema.parse({
        key: 'class_ref',
        type: 'ref',
        value: { kind: 'class', id: 'wizard' }
      })
    ).toThrowError(/Invalid discriminator value|type/i);
  });

  it('accepts enriched rules sections with linked rules and provenance', () => {
    expect(rulesSectionSchema.parse({
      id: 'spellcasting_basics',
      title: 'Spellcasting Basics',
      summary: 'Core spellcasting loop for the module.',
      text: 'Casting a spell uses an action unless a rule says otherwise.',
      sectionType: 'procedure',
      tags: ['magic', 'combat'],
      linkedRules: [{ kind: 'rules_section', id: 'concentration' }],
      source: [
        {
          sourceId: 'srd_core',
          citation: 'SRD Core Rules',
          locator: 'Spellcasting',
          excerptRef: 'spellcasting-basics'
        }
      ]
    })).toEqual(expect.objectContaining({
      id: 'spellcasting_basics',
      sectionType: 'procedure'
    }));
  });

  it('accepts compendium records, relationship definitions, and play bundle recipes', () => {
    expect(compendiumDefinitionsDocumentSchema.parse({
      kinds: [
        {
          id: 'spell',
          dataSchema: 'compendium/schema/spell.schema.yaml',
          filterableFacetKeys: ['level', 'school', 'ritual'],
          relationshipKinds: ['available_to', 'clarified_by']
        }
      ],
      relationshipKinds: [
        {
          id: 'available_to',
          sourceKinds: ['spell'],
          targetKinds: ['class'],
          qualifierKeys: [
            { key: 'access_mode', type: 'string' }
          ]
        }
      ]
    })).toEqual(expect.objectContaining({
      kinds: [expect.objectContaining({ id: 'spell' })]
    }));

    expect(compendiumRecordSchema.parse({
      kind: 'spell',
      id: 'ember_dart',
      name: 'Ember Dart',
      aliases: ['ember-dart'],
      summary: 'A quick burst of fire.',
      text: 'You hurl a mote of fire at a creature you can see.',
      facets: [
        { key: 'level', type: 'number', value: 1 },
        { key: 'ritual', type: 'boolean', value: false }
      ],
      relationships: [
        {
          kind: 'available_to',
          target: { kind: 'class', id: 'mage' },
          qualifiers: [{ key: 'access_mode', type: 'string', value: 'prepared' }]
        }
      ],
      linkedRules: [{ kind: 'rules_section', id: 'spellcasting_basics' }],
      source: [{ sourceId: 'srd_core', citation: 'SRD Core Rules' }],
      data: { damage: '1d6 fire' }
    })).toEqual(expect.objectContaining({
      kind: 'spell',
      id: 'ember_dart'
    }));

    expect(playBundleRecipeDocumentSchema.parse({
      recipes: [
        {
          id: 'spell_use',
          seedKinds: ['spell'],
          includeDirectLinkedRules: true,
          relationshipKinds: ['available_to', 'clarified_by'],
          allowFollowupHop: true,
          maxRecords: 6,
          maxRulesSections: 6,
          maxRelationships: 10
        }
      ]
    })).toEqual(expect.objectContaining({
      recipes: [expect.objectContaining({ id: 'spell_use' })]
    }));
  });
});
```

- [ ] **Step 2: Run the tests to verify the missing contract fails**

Run:

```bash
./node_modules/.bin/vitest run tests/rules/types.test.ts
```

Expected: FAIL with module resolution errors for `../../src/rules/types.js` and missing exported schemas.

- [ ] **Step 3: Implement the shared schema file and manifest block**

Create `src/rules/types.ts`:

```ts
import { z } from 'zod';
import { packScopedRefSchema } from '../capabilities/types.js';

const definitionIdSchema = z.string().trim().min(1);
const filePathSchema = z.string().trim().min(1);

export const sourceAttributionSchema = z.object({
  sourceId: definitionIdSchema,
  citation: z.string().trim().min(1),
  locator: z.string().trim().min(1).optional(),
  excerptRef: z.string().trim().min(1).optional()
}).strict();

export const facetValueSchema = z.discriminatedUnion('type', [
  z.object({ key: definitionIdSchema, type: z.literal('string'), value: z.string().trim().min(1) }).strict(),
  z.object({ key: definitionIdSchema, type: z.literal('string[]'), values: z.array(z.string().trim().min(1)).min(1) }).strict(),
  z.object({ key: definitionIdSchema, type: z.literal('number'), value: z.number().finite() }).strict(),
  z.object({ key: definitionIdSchema, type: z.literal('boolean'), value: z.boolean() }).strict()
]);

export const relationshipEdgeSchema = z.object({
  kind: definitionIdSchema,
  target: packScopedRefSchema,
  qualifiers: z.array(facetValueSchema).default([])
}).strict();

export const rulesSectionSchema = z.object({
  id: definitionIdSchema,
  title: z.string().trim().min(1),
  summary: z.string().trim().min(1).optional(),
  text: z.string().trim().min(1),
  sectionType: definitionIdSchema.optional(),
  tags: z.array(definitionIdSchema).default([]),
  linkedRules: z.array(packScopedRefSchema).default([]),
  relationships: z.array(relationshipEdgeSchema).default([]),
  source: z.array(sourceAttributionSchema).min(1)
}).strict();

export const compendiumRecordSchema = z.object({
  kind: definitionIdSchema,
  id: definitionIdSchema,
  name: z.string().trim().min(1),
  aliases: z.array(z.string().trim().min(1)).default([]),
  summary: z.string().trim().min(1),
  text: z.string().trim().min(1).optional(),
  tags: z.array(definitionIdSchema).default([]),
  facets: z.array(facetValueSchema).default([]),
  linkedRules: z.array(packScopedRefSchema).default([]),
  relationships: z.array(relationshipEdgeSchema).default([]),
  source: z.array(sourceAttributionSchema).min(1),
  data: z.unknown()
}).strict();

export const compendiumKindDefinitionSchema = z.object({
  id: definitionIdSchema,
  dataSchema: filePathSchema,
  filterableFacetKeys: z.array(definitionIdSchema).default([]),
  relationshipKinds: z.array(definitionIdSchema).default([])
}).strict();

export const relationshipKindDefinitionSchema = z.object({
  id: definitionIdSchema,
  sourceKinds: z.array(definitionIdSchema).min(1),
  targetKinds: z.array(definitionIdSchema).min(1),
  qualifierKeys: z.array(
    z.object({
      key: definitionIdSchema,
      type: z.enum(['string', 'string[]', 'number', 'boolean'])
    }).strict()
  ).default([])
}).strict();

export const compendiumDefinitionsDocumentSchema = z.object({
  kinds: z.array(compendiumKindDefinitionSchema).min(1),
  relationshipKinds: z.array(relationshipKindDefinitionSchema).default([])
}).strict();

export const sourceCatalogDocumentSchema = z.object({
  sources: z.array(
    z.object({
      id: definitionIdSchema,
      title: z.string().trim().min(1),
      locator: z.string().trim().min(1).optional()
    }).strict()
  ).default([])
}).strict();

export const compendiumRecordsDocumentSchema = z.object({
  records: z.array(compendiumRecordSchema).default([])
}).strict();

export const playBundleRecipeSchema = z.object({
  id: definitionIdSchema,
  seedKinds: z.array(definitionIdSchema).min(1),
  includeDirectLinkedRules: z.boolean().default(true),
  relationshipKinds: z.array(definitionIdSchema).default([]),
  allowFollowupHop: z.boolean().default(false),
  maxRecords: z.number().int().min(1),
  maxRulesSections: z.number().int().min(1),
  maxRelationships: z.number().int().min(1)
}).strict();

export const playBundleRecipeDocumentSchema = z.object({
  recipes: z.array(playBundleRecipeSchema).default([])
}).strict();
```

Modify `src/modules/types.ts`:

```ts
import {
  compendiumDefinitionsDocumentSchema,
  compendiumRecordSchema,
  playBundleRecipeSchema,
  rulesSectionSchema,
  sourceCatalogDocumentSchema
} from '../rules/types.js';

const compendiumContractSchema = z.object({
  definitions: z.string().min(1),
  sources: z.string().min(1),
  records: z.array(z.string().min(1)).default([]),
  recipes: z.string().min(1)
}).strict();

export const moduleRuleSchema = rulesSectionSchema;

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
    compendium: compendiumContractSchema.optional(),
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
  rules: z.infer<typeof rulesSectionSchema>[];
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
    compendium: compendiumContractSchema.optional(),
    rules: z.array(z.string().min(1)).default([]),
    prompts: z.object({
      root: z.string().min(1)
    }).strict(),
    extensions: z.object({
      mode: z.string().min(1)
    }).strict()
  })
  .strict();
```

- [ ] **Step 4: Run the schema tests and existing module type tests**

Run:

```bash
./node_modules/.bin/vitest run tests/rules/types.test.ts tests/modules/module-loader.test.ts -t "phase 1 capability"
```

Expected: `tests/rules/types.test.ts` PASS; the filtered existing module-loader test still PASSes because `compendium` is optional.

- [ ] **Step 5: Commit the shared contract**

```bash
git add src/rules/types.ts src/modules/types.ts tests/rules/types.test.ts
git commit -m "feat: add rules and compendium contract schemas"
```

## Task 2: Load And Validate Compendium-Aware Modules

**Files:**
- Create: `src/rules/definition-loader.ts`
- Modify: `src/modules/validation.ts`
- Modify: `src/rules/rules-pack.ts`
- Modify: `tests/modules/module-loader.test.ts`
- Modify: `tests/modules/module-check.test.ts`
- Modify: `systems/example-fantasy/0.2.0/module.yaml`
- Create: `systems/example-fantasy/0.2.0/compendium/definitions.yaml`
- Create: `systems/example-fantasy/0.2.0/compendium/sources.yaml`
- Create: `systems/example-fantasy/0.2.0/compendium/records.yaml`
- Create: `systems/example-fantasy/0.2.0/compendium/recipes.yaml`
- Modify: `systems/example-fantasy/0.2.0/rules/ability_checks.yaml`
- Modify: `systems/example-fantasy/0.2.0/rules/initiative.yaml`

- [ ] **Step 1: Write failing loader and module-check tests for compendium support**

Modify `tests/modules/module-loader.test.ts`:

```ts
it('loads a module with enriched rules metadata, compendium records, and bundle recipes', () => {
  const moduleRoot = createModuleRoot({
    ruleFileLines: [
      'id: ability_checks',
      'title: Ability Checks',
      'summary: Roll when the outcome matters.',
      'text: Roll when the outcome is uncertain.',
      'sectionType: procedure',
      'tags:',
      '  - skills',
      'linkedRules: []',
      'relationships: []',
      'source:',
      '  - sourceId: core',
      '    citation: Core Rules'
    ],
    extraTopLevelLines: [
      'compendium:',
      '  definitions: compendium/definitions.yaml',
      '  sources: compendium/sources.yaml',
      '  records:',
      '    - compendium/records.yaml',
      '  recipes: compendium/recipes.yaml'
    ]
  });

  mkdirSync(path.join(moduleRoot, 'compendium'), { recursive: true });
  writeFileSync(path.join(moduleRoot, 'compendium', 'definitions.yaml'), [
    'kinds:',
    '  - id: class',
    '    dataSchema: compendium/schema/class.schema.yaml',
    '    filterableFacetKeys: [role]',
    '    relationshipKinds: [grants_feature]',
    '  - id: feature',
    '    dataSchema: compendium/schema/feature.schema.yaml',
    '    filterableFacetKeys: [level]',
    '    relationshipKinds: []',
    'relationshipKinds:',
    '  - id: grants_feature',
    '    sourceKinds: [class]',
    '    targetKinds: [feature]',
    '    qualifierKeys:',
    '      - key: level',
    '        type: number'
  ].join('\\n'));
  writeFileSync(path.join(moduleRoot, 'compendium', 'sources.yaml'), [
    'sources:',
    '  - id: core',
    '    title: Core Rules'
  ].join('\\n'));
  writeFileSync(path.join(moduleRoot, 'compendium', 'records.yaml'), [
    'records:',
    '  - kind: class',
    '    id: scout',
    '    name: Scout',
    '    summary: A careful explorer.',
    '    source: [{ sourceId: core, citation: Core Rules }]',
    '    relationships:',
    '      - kind: grants_feature',
    '        target: { kind: feature, id: patient_eye }',
    '        qualifiers:',
    '          - key: level',
    '            type: number',
    '            value: 1',
    '    data:',
    '      hitDie: d8',
    '  - kind: feature',
    '    id: patient_eye',
    '    name: Patient Eye',
    '    summary: You excel at waiting for the right moment.',
    '    facets:',
    '      - key: level',
    '        type: number',
    '        value: 1',
    '    source: [{ sourceId: core, citation: Core Rules }]',
    '    data:',
    '      benefit: awareness'
  ].join('\\n'));
  writeFileSync(path.join(moduleRoot, 'compendium', 'recipes.yaml'), [
    'recipes:',
    '  - id: feature_use',
    '    seedKinds: [feature]',
    '    includeDirectLinkedRules: true',
    '    relationshipKinds: []',
    '    allowFollowupHop: false',
    '    maxRecords: 4',
    '    maxRulesSections: 4',
    '    maxRelationships: 4'
  ].join('\\n'));
  mkdirSync(path.join(moduleRoot, 'compendium', 'schema'), { recursive: true });
  writeFileSync(path.join(moduleRoot, 'compendium', 'schema', 'class.schema.yaml'), 'type: object');
  writeFileSync(path.join(moduleRoot, 'compendium', 'schema', 'feature.schema.yaml'), 'type: object');

  const system = loadSystemModule(pathToFileURL(moduleRoot + path.sep));

  expect(system.rules[0]).toEqual(expect.objectContaining({
    id: 'ability_checks',
    summary: 'Roll when the outcome matters.',
    sectionType: 'procedure'
  }));
  expect(system.compendium).toEqual(expect.objectContaining({
    records: expect.arrayContaining([
      expect.objectContaining({ kind: 'class', id: 'scout' }),
      expect.objectContaining({ kind: 'feature', id: 'patient_eye' })
    ]),
    recipes: [expect.objectContaining({ id: 'feature_use' })]
  }));
});

it('rejects undeclared kinds, bad linked rules, and unknown relationship targets', () => {
  const moduleRoot = createModuleRoot({
    ruleFileLines: [
      'id: ability_checks',
      'title: Ability Checks',
      'summary: Roll when the outcome matters.',
      'text: Roll when the outcome is uncertain.',
      'sectionType: procedure',
      'tags:',
      '  - skills',
      'linkedRules: []',
      'relationships: []',
      'source:',
      '  - sourceId: core',
      '    citation: Core Rules'
    ],
    extraTopLevelLines: [
      'compendium:',
      '  definitions: compendium/definitions.yaml',
      '  sources: compendium/sources.yaml',
      '  records:',
      '    - compendium/records.yaml',
      '  recipes: compendium/recipes.yaml'
    ]
  });

  mkdirSync(path.join(moduleRoot, 'compendium', 'schema'), { recursive: true });
  writeFileSync(path.join(moduleRoot, 'compendium', 'definitions.yaml'), [
    'kinds:',
    '  - id: class',
    '    dataSchema: compendium/schema/class.schema.yaml',
    '    filterableFacetKeys: [role]',
    '    relationshipKinds: [grants_feature]',
    '  - id: feature',
    '    dataSchema: compendium/schema/feature.schema.yaml',
    '    filterableFacetKeys: [level]',
    '    relationshipKinds: []',
    'relationshipKinds:',
    '  - id: grants_feature',
    '    sourceKinds: [class]',
    '    targetKinds: [feature]',
    '    qualifierKeys:',
    '      - key: level',
    '        type: number'
  ].join('\\n'));
  writeFileSync(path.join(moduleRoot, 'compendium', 'sources.yaml'), [
    'sources:',
    '  - id: core',
    '    title: Core Rules'
  ].join('\\n'));
  writeFileSync(path.join(moduleRoot, 'compendium', 'records.yaml'), [
    'records:',
    '  - kind: spell',
    '    id: ember_dart',
    '    name: Ember Dart',
    '    summary: A burst of flame.',
    '    linkedRules:',
    '      - kind: rules_section',
    '        id: missing_rule',
    '    relationships:',
    '      - kind: grants_feature',
    '        target: { kind: feature, id: missing }',
    '        qualifiers:',
    '          - key: level',
    '            type: number',
    '            value: 1',
    '    source:',
    '      - sourceId: core',
    '        citation: Core Rules',
    '    data: {}'
  ].join('\\n'));
  writeFileSync(path.join(moduleRoot, 'compendium', 'recipes.yaml'), 'recipes: []');
  writeFileSync(path.join(moduleRoot, 'compendium', 'schema', 'class.schema.yaml'), 'type: object');
  writeFileSync(path.join(moduleRoot, 'compendium', 'schema', 'feature.schema.yaml'), 'type: object');

  let error: unknown;

  try {
    loadSystemModule(pathToFileURL(moduleRoot + path.sep));
  } catch (caught) {
    error = caught;
  }

  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).toContain('spell');
  expect((error as Error).message).toContain('missing_rule');
  expect((error as Error).message).toContain('missing');
});
```

Modify `tests/modules/module-check.test.ts`:

```ts
it('surfaces compendium validation diagnostics through module-check', () => {
  const rootDir = createBrokenModuleRoot();

  mkdirSync(path.join(rootDir, 'compendium'), { recursive: true });
  writeModuleManifest(rootDir, [
    'id: example-fantasy',
    'version: 0.2.0',
    'displayName: Example Fantasy',
    'engineVersion: 1',
    'defaultLocale: en',
    'supportedLocales:',
    '  - en',
    'schema:',
    '  character: schema/missing-character.yaml',
    '  resources: schema/resources.yaml',
    '  effects: schema/effects.yaml',
    'character:',
    '  creation: creation/character.yaml',
    '  mappings:',
    '    displayName: /identity/name',
    'rules: []',
    'compendium:',
    '  definitions: compendium/definitions.yaml',
    '  sources: compendium/sources.yaml',
    '  records:',
    '    - compendium/records.yaml',
    '  recipes: compendium/recipes.yaml',
    'prompts:',
    '  root: prompts',
    'extensions:',
    '  mode: declarative'
  ]);

  writeFileSync(path.join(rootDir, 'compendium', 'definitions.yaml'), [
    'kinds:',
    '  - id: spell',
    '    dataSchema: compendium/schema/spell.schema.yaml',
    '    filterableFacetKeys: [level]',
    '    relationshipKinds: []',
    'relationshipKinds: []'
  ].join('\\n'));
  writeFileSync(path.join(rootDir, 'compendium', 'sources.yaml'), 'sources: []');
  mkdirSync(path.join(rootDir, 'compendium', 'schema'), { recursive: true });
  writeFileSync(path.join(rootDir, 'compendium', 'schema', 'spell.schema.yaml'), 'type: object');
  writeFileSync(path.join(rootDir, 'compendium', 'records.yaml'), [
    'records:',
    '  - kind: spell',
    '    id: ember_dart',
    '    name: Ember Dart',
    '    summary: A burst of flame.',
    '    linkedRules:',
    '      - kind: rules_section',
    '        id: missing_rule',
    '    source:',
    '      - sourceId: missing_source',
    '        citation: Missing Source',
    '    data: {}'
  ].join('\\n'));
  writeFileSync(path.join(rootDir, 'compendium', 'recipes.yaml'), 'recipes: []');

  const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

  expect(result.diagnostics).toEqual(expect.arrayContaining([
    expect.objectContaining({
      code: 'module_compendium_invalid',
      file: 'compendium/records.yaml',
      message: expect.stringContaining('missing_rule')
    }),
    expect.objectContaining({
      code: 'module_compendium_invalid',
      file: 'compendium/records.yaml',
      message: expect.stringContaining('missing_source')
    })
  ]));
});
```

- [ ] **Step 2: Run the loader and checker tests to confirm the gap**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/module-loader.test.ts tests/modules/module-check.test.ts
```

Expected: FAIL because `compendium` is not loaded or validated yet.

- [ ] **Step 3: Implement compendium document loading, validation, and the fixture module**

Create `src/rules/definition-loader.ts`:

```ts
import fs from 'node:fs';
import YAML from 'yaml';
import { Ajv } from 'ajv';
import {
  compendiumDefinitionsDocumentSchema,
  compendiumRecordsDocumentSchema,
  playBundleRecipeDocumentSchema,
  sourceCatalogDocumentSchema
} from './types.js';

const ajv = new Ajv({ allErrors: true, strict: true });

export function parseYamlFile(pathname: string) {
  return YAML.parse(fs.readFileSync(pathname, 'utf8'));
}

export function loadCompendiumBundle(input: {
  definitionsPath: string;
  sourcesPath: string;
  recordPaths: string[];
  recipesPath: string;
}) {
  const definitions = compendiumDefinitionsDocumentSchema.parse(parseYamlFile(input.definitionsPath));
  const sources = sourceCatalogDocumentSchema.parse(parseYamlFile(input.sourcesPath));
  const records = input.recordPaths.flatMap((recordPath) =>
    compendiumRecordsDocumentSchema.parse(parseYamlFile(recordPath)).records
  );
  const recipes = playBundleRecipeDocumentSchema.parse(parseYamlFile(input.recipesPath)).recipes;

  for (const kind of definitions.kinds) {
    const compiled = ajv.compile(parseYamlFile(kind.dataSchema.startsWith('/')
      ? kind.dataSchema
      : new URL(kind.dataSchema, `file://${input.definitionsPath}`).pathname
    ));

    for (const record of records.filter((entry) => entry.kind === kind.id)) {
      if (!compiled(record.data)) {
        throw new Error(`Compendium record ${record.kind}:${record.id} failed data schema validation`);
      }
    }
  }

  return { definitions, sources, records, recipes };
}
```

Modify `src/modules/validation.ts`:

```ts
import { loadCompendiumBundle } from '../rules/definition-loader.js';

const compendiumDefinitions = manifest.compendium
  ? resolveReadableModulePath(identity, manifest.compendium.definitions, 'file', 'compendium.definitions', diagnostics)
  : null;
const compendiumSources = manifest.compendium
  ? resolveReadableModulePath(identity, manifest.compendium.sources, 'file', 'compendium.sources', diagnostics)
  : null;
const compendiumRecipes = manifest.compendium
  ? resolveReadableModulePath(identity, manifest.compendium.recipes, 'file', 'compendium.recipes', diagnostics)
  : null;
const compendiumRecordPaths = manifest.compendium
  ? manifest.compendium.records
      .map((relativePath, index) =>
        resolveReadableModulePath(identity, relativePath, 'file', `compendium.records[${index}]`, diagnostics)
      )
      .filter((value): value is string => value !== null)
  : [];

const compendium =
  compendiumDefinitions && compendiumSources && compendiumRecipes
    ? (() => {
        try {
          return loadCompendiumBundle({
            definitionsPath: compendiumDefinitions,
            sourcesPath: compendiumSources,
            recordPaths: compendiumRecordPaths,
            recipesPath: compendiumRecipes
          });
        } catch (error) {
          addDiagnostic(diagnostics, {
            code: 'module_compendium_invalid',
            message: `Invalid compendium bundle: ${toMessage(error)}`,
            rootDir,
            moduleId: manifest.id,
            moduleVersion: manifest.version,
            file: manifest.compendium?.definitions ?? 'compendium/definitions.yaml'
          });
          return null;
        }
      })()
    : undefined;
```

Extend the integrity pass in `src/modules/validation.ts`:

```ts
if (compendium) {
  const knownRuleIds = new Set(rules.map((entry) => entry.rule.id));
  const knownSourceIds = new Set(compendium.sources.sources.map((source) => source.id));
  const declaredKinds = new Set(compendium.definitions.kinds.map((kind) => kind.id));
  const knownRefs = new Set(compendium.records.map((record) => `${record.kind}:${record.id}`));
  const declaredRelationshipKinds = new Map(
    compendium.definitions.relationshipKinds.map((entry) => [entry.id, entry])
  );

  for (const record of compendium.records) {
    if (!declaredKinds.has(record.kind)) {
      addDiagnostic(diagnostics, { code: 'module_compendium_invalid', message: `Undeclared compendium kind "${record.kind}"`, rootDir, moduleId: identity.moduleId, moduleVersion: identity.moduleVersion, file: manifest.compendium?.records[0] ?? 'compendium/records.yaml' });
    }

    for (const linkedRule of record.linkedRules) {
      if (linkedRule.kind !== 'rules_section' || !knownRuleIds.has(linkedRule.id)) {
        addDiagnostic(diagnostics, { code: 'module_compendium_invalid', message: `Unknown linked rules section "${linkedRule.kind}:${linkedRule.id}"`, rootDir, moduleId: identity.moduleId, moduleVersion: identity.moduleVersion, file: manifest.compendium?.records[0] ?? 'compendium/records.yaml' });
      }
    }

    for (const source of record.source) {
      if (!knownSourceIds.has(source.sourceId)) {
        addDiagnostic(diagnostics, { code: 'module_compendium_invalid', message: `Unknown source id "${source.sourceId}"`, rootDir, moduleId: identity.moduleId, moduleVersion: identity.moduleVersion, file: manifest.compendium?.records[0] ?? 'compendium/records.yaml' });
      }
    }

    for (const relationship of record.relationships) {
      const relationshipKind = declaredRelationshipKinds.get(relationship.kind);
      if (!relationshipKind) {
        addDiagnostic(diagnostics, { code: 'module_compendium_invalid', message: `Undeclared relationship kind "${relationship.kind}"`, rootDir, moduleId: identity.moduleId, moduleVersion: identity.moduleVersion, file: manifest.compendium?.records[0] ?? 'compendium/records.yaml' });
        continue;
      }

      if (relationship.target.kind === 'rules_section') {
        if (!knownRuleIds.has(relationship.target.id)) {
          addDiagnostic(diagnostics, { code: 'module_compendium_invalid', message: `Unknown rules_section target "${relationship.target.id}"`, rootDir, moduleId: identity.moduleId, moduleVersion: identity.moduleVersion, file: manifest.compendium?.records[0] ?? 'compendium/records.yaml' });
        }
        continue;
      }

      if (!knownRefs.has(`${relationship.target.kind}:${relationship.target.id}`)) {
        addDiagnostic(diagnostics, { code: 'module_compendium_invalid', message: `Unknown relationship target "${relationship.target.kind}:${relationship.target.id}"`, rootDir, moduleId: identity.moduleId, moduleVersion: identity.moduleVersion, file: manifest.compendium?.records[0] ?? 'compendium/records.yaml' });
      }
    }
  }
}
```

Modify `src/rules/rules-pack.ts`:

```ts
import type { LoadedSystemModule } from '../modules/types.js';

export function createRulesPackFromModule(input: LoadedSystemModule) {
  return {
    id: `${input.id}@${input.version}`,
    system: input.id,
    version: input.version,
    sections: input.rules,
    compendium: {
      definitions: input.compendium?.definitions ?? { kinds: [], relationshipKinds: [] },
      records: input.compendium?.records ?? [],
      recipes: input.compendium?.recipes ?? []
    }
  };
}
```

Update `systems/example-fantasy/0.2.0/module.yaml`:

```yaml
capabilities:
  families:
    - rules_compendium_access
compendium:
  definitions: compendium/definitions.yaml
  sources: compendium/sources.yaml
  records:
    - compendium/records.yaml
  recipes: compendium/recipes.yaml
```

Create `systems/example-fantasy/0.2.0/compendium/definitions.yaml`:

```yaml
kinds:
  - id: class
    dataSchema: compendium/schema/class.schema.yaml
    filterableFacetKeys: [role]
    relationshipKinds: [grants_feature, offers_spell]
  - id: feature
    dataSchema: compendium/schema/feature.schema.yaml
    filterableFacetKeys: [level]
    relationshipKinds: []
  - id: spell
    dataSchema: compendium/schema/spell.schema.yaml
    filterableFacetKeys: [level, school]
    relationshipKinds: [available_to]
relationshipKinds:
  - id: grants_feature
    sourceKinds: [class]
    targetKinds: [feature]
    qualifierKeys:
      - key: level
        type: number
  - id: offers_spell
    sourceKinds: [class]
    targetKinds: [spell]
    qualifierKeys:
      - key: access_mode
        type: string
  - id: available_to
    sourceKinds: [spell]
    targetKinds: [class]
    qualifierKeys:
      - key: access_mode
        type: string
```

- [ ] **Step 4: Run the loader tests and fix any path/validation mismatches**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/module-loader.test.ts tests/modules/module-check.test.ts
```

Expected: PASS with new compendium-loading coverage and no regressions in the existing module loader surface.

- [ ] **Step 5: Commit the module-loading slice**

```bash
git add src/rules/definition-loader.ts src/modules/validation.ts src/rules/rules-pack.ts src/modules/types.ts tests/modules/module-loader.test.ts tests/modules/module-check.test.ts systems/example-fantasy/0.2.0/module.yaml systems/example-fantasy/0.2.0/compendium systems/example-fantasy/0.2.0/rules/ability_checks.yaml systems/example-fantasy/0.2.0/rules/initiative.yaml
git commit -m "feat: load and validate compendium-aware modules"
```

## Task 3: Persist Indexed Retrieval Surfaces In SQLite

**Files:**
- Create: `src/db/migrations/0015_rules_compendium_foundation.sql`
- Modify: `src/rules/rules-service.ts`
- Modify: `tests/rules/rules-service.test.ts`

- [ ] **Step 1: Write failing service tests for exact lookup, scalar facet filtering, traversal, and play bundles**

Modify `tests/rules/rules-service.test.ts`:

```ts
it('indexes enriched rules metadata and exact record lookup by id, name, and alias', () => {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const service = createRulesService(db);

  service.indexPack({
    id: 'demo@0.1.0',
    system: 'demo',
    version: '0.1.0',
    sections: [
      {
        id: 'spellcasting_basics',
        title: 'Spellcasting Basics',
        summary: 'How spells are cast.',
        text: 'Casting a spell uses an action unless a rule says otherwise.',
        sectionType: 'procedure',
        tags: ['magic'],
        linkedRules: [],
        relationships: [],
        source: [{ sourceId: 'core', citation: 'Core Rules' }]
      }
    ],
    compendium: {
      definitions: {
        kinds: [
          { id: 'class', dataSchema: 'class.schema.yaml', filterableFacetKeys: ['role'], relationshipKinds: ['grants_feature'] },
          { id: 'feature', dataSchema: 'feature.schema.yaml', filterableFacetKeys: ['level'], relationshipKinds: [] },
          { id: 'spell', dataSchema: 'spell.schema.yaml', filterableFacetKeys: ['level', 'school'], relationshipKinds: ['available_to'] }
        ],
        relationshipKinds: [
          { id: 'available_to', sourceKinds: ['spell'], targetKinds: ['class'], qualifierKeys: [{ key: 'access_mode', type: 'string' }] },
          { id: 'grants_feature', sourceKinds: ['class'], targetKinds: ['feature'], qualifierKeys: [{ key: 'level', type: 'number' }] }
        ]
      },
      records: [
        {
          kind: 'class',
          id: 'mage',
          name: 'Mage',
          aliases: ['wizard-like'],
          summary: 'A studied caster.',
          facets: [{ key: 'role', type: 'string', value: 'caster' }],
          relationships: [],
          linkedRules: [],
          source: [{ sourceId: 'core', citation: 'Core Rules' }],
          data: {}
        },
        {
          kind: 'spell',
          id: 'ember_dart',
          name: 'Ember Dart',
          aliases: ['ember-dart'],
          summary: 'A quick burst of fire.',
          text: 'You hurl a mote of fire.',
          facets: [
            { key: 'level', type: 'number', value: 1 },
            { key: 'school', type: 'string', value: 'evocation' }
          ],
          relationships: [
            {
              kind: 'available_to',
              target: { kind: 'class', id: 'mage' },
              qualifiers: [{ key: 'access_mode', type: 'string', value: 'prepared' }]
            }
          ],
          linkedRules: [{ kind: 'rules_section', id: 'spellcasting_basics' }],
          source: [{ sourceId: 'core', citation: 'Core Rules' }],
          data: {}
        }
      ],
      recipes: [
        {
          id: 'spell_use',
          seedKinds: ['spell'],
          includeDirectLinkedRules: true,
          relationshipKinds: ['available_to'],
          allowFollowupHop: false,
          maxRecords: 4,
          maxRulesSections: 4,
          maxRelationships: 4
        }
      ]
    }
  });

  expect(service.getCompendiumEntry({ packId: 'demo@0.1.0', kind: 'spell', idOrName: 'ember_dart' }))
    .toEqual(expect.objectContaining({ id: 'ember_dart' }));
  expect(service.getCompendiumEntry({ packId: 'demo@0.1.0', kind: 'spell', idOrName: 'Ember Dart' }))
    .toEqual(expect.objectContaining({ id: 'ember_dart' }));
  expect(service.getCompendiumEntry({ packId: 'demo@0.1.0', kind: 'spell', idOrName: 'ember-dart' }))
    .toEqual(expect.objectContaining({ id: 'ember_dart' }));
});

it('filters compendium records by scalar facets and traverses relationships separately', () => {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const service = createRulesService(db);

  service.indexPack({
    id: 'demo@0.1.0',
    system: 'demo',
    version: '0.1.0',
    sections: [
      {
        id: 'spellcasting_basics',
        title: 'Spellcasting Basics',
        summary: 'How spellcasting works.',
        text: 'A spell consumes focus.',
        sectionType: 'procedure',
        tags: ['magic'],
        linkedRules: [],
        relationships: [],
        source: [{ sourceId: 'core', citation: 'Core Rules' }]
      }
    ],
    compendium: {
      definitions: {
        kinds: [
          { id: 'class', dataSchema: 'class.schema.yaml', filterableFacetKeys: ['role'], relationshipKinds: ['grants_feature'] },
          { id: 'feature', dataSchema: 'feature.schema.yaml', filterableFacetKeys: ['level'], relationshipKinds: [] },
          { id: 'spell', dataSchema: 'spell.schema.yaml', filterableFacetKeys: ['level', 'school'], relationshipKinds: ['available_to'] }
        ],
        relationshipKinds: [
          { id: 'available_to', sourceKinds: ['spell'], targetKinds: ['class'], qualifierKeys: [{ key: 'access_mode', type: 'string' }] },
          { id: 'grants_feature', sourceKinds: ['class'], targetKinds: ['feature'], qualifierKeys: [{ key: 'level', type: 'number' }] }
        ]
      },
      sources: {
        sources: [{ id: 'core', title: 'Core Rules' }]
      },
      records: [
        {
          kind: 'class',
          id: 'mage',
          name: 'Mage',
          aliases: ['wizard-like'],
          summary: 'A studied caster.',
          facets: [{ key: 'role', type: 'string', value: 'caster' }],
          relationships: [],
          linkedRules: [],
          source: [{ sourceId: 'core', citation: 'Core Rules' }],
          data: {}
        },
        {
          kind: 'spell',
          id: 'ember_dart',
          name: 'Ember Dart',
          aliases: ['ember-dart'],
          summary: 'A quick burst of fire.',
          text: 'You hurl a mote of fire.',
          facets: [
            { key: 'level', type: 'number', value: 1 },
            { key: 'school', type: 'string', value: 'evocation' }
          ],
          relationships: [
            {
              kind: 'available_to',
              target: { kind: 'class', id: 'mage' },
              qualifiers: [{ key: 'access_mode', type: 'string', value: 'prepared' }]
            }
          ],
          linkedRules: [{ kind: 'rules_section', id: 'spellcasting_basics' }],
          source: [{ sourceId: 'core', citation: 'Core Rules' }],
          data: {}
        }
      ],
      recipes: [
        {
          id: 'spell_use',
          seedKinds: ['spell'],
          includeDirectLinkedRules: true,
          relationshipKinds: ['available_to'],
          allowFollowupHop: false,
          maxRecords: 4,
          maxRulesSections: 4,
          maxRelationships: 4
        }
      ]
    }
  });

  expect(service.searchCompendium({
    packId: 'demo@0.1.0',
    kind: 'spell',
    filters: [{ key: 'level', equals: 1 }]
  })).toEqual([
    expect.objectContaining({ kind: 'spell', id: 'ember_dart' })
  ]);

  expect(service.getRelated({
    packId: 'demo@0.1.0',
    ref: { kind: 'class', id: 'mage' },
    direction: 'reverse',
    relationshipKinds: ['available_to'],
    targetKinds: ['spell']
  })).toEqual([
    expect.objectContaining({
      relationship: expect.objectContaining({
        kind: 'available_to',
        source: { kind: 'spell', id: 'ember_dart' },
        target: { kind: 'class', id: 'mage' }
      }),
      record: expect.objectContaining({ kind: 'spell', id: 'ember_dart' })
    })
  ]);
});

it('builds a bounded play bundle from a recipe and seed refs', () => {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const service = createRulesService(db);

  service.indexPack({
    id: 'demo@0.1.0',
    system: 'demo',
    version: '0.1.0',
    sections: [
      {
        id: 'spellcasting_basics',
        title: 'Spellcasting Basics',
        summary: 'How spellcasting works.',
        text: 'A spell consumes focus.',
        sectionType: 'procedure',
        tags: ['magic'],
        linkedRules: [],
        relationships: [],
        source: [{ sourceId: 'core', citation: 'Core Rules' }]
      }
    ],
    compendium: {
      definitions: {
        kinds: [
          { id: 'class', dataSchema: 'class.schema.yaml', filterableFacetKeys: ['role'], relationshipKinds: ['grants_feature'] },
          { id: 'feature', dataSchema: 'feature.schema.yaml', filterableFacetKeys: ['level'], relationshipKinds: [] },
          { id: 'spell', dataSchema: 'spell.schema.yaml', filterableFacetKeys: ['level', 'school'], relationshipKinds: ['available_to'] }
        ],
        relationshipKinds: [
          { id: 'available_to', sourceKinds: ['spell'], targetKinds: ['class'], qualifierKeys: [{ key: 'access_mode', type: 'string' }] },
          { id: 'grants_feature', sourceKinds: ['class'], targetKinds: ['feature'], qualifierKeys: [{ key: 'level', type: 'number' }] }
        ]
      },
      sources: {
        sources: [{ id: 'core', title: 'Core Rules' }]
      },
      records: [
        {
          kind: 'class',
          id: 'mage',
          name: 'Mage',
          aliases: ['wizard-like'],
          summary: 'A studied caster.',
          facets: [{ key: 'role', type: 'string', value: 'caster' }],
          relationships: [],
          linkedRules: [],
          source: [{ sourceId: 'core', citation: 'Core Rules' }],
          data: {}
        },
        {
          kind: 'spell',
          id: 'ember_dart',
          name: 'Ember Dart',
          aliases: ['ember-dart'],
          summary: 'A quick burst of fire.',
          text: 'You hurl a mote of fire.',
          facets: [
            { key: 'level', type: 'number', value: 1 },
            { key: 'school', type: 'string', value: 'evocation' }
          ],
          relationships: [
            {
              kind: 'available_to',
              target: { kind: 'class', id: 'mage' },
              qualifiers: [{ key: 'access_mode', type: 'string', value: 'prepared' }]
            }
          ],
          linkedRules: [{ kind: 'rules_section', id: 'spellcasting_basics' }],
          source: [{ sourceId: 'core', citation: 'Core Rules' }],
          data: {}
        }
      ],
      recipes: [
        {
          id: 'spell_use',
          seedKinds: ['spell'],
          includeDirectLinkedRules: true,
          relationshipKinds: ['available_to'],
          allowFollowupHop: false,
          maxRecords: 4,
          maxRulesSections: 4,
          maxRelationships: 4
        }
      ]
    }
  });

  expect(service.buildPlayBundle({
    packId: 'demo@0.1.0',
    recipeId: 'spell_use',
    focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
  })).toEqual(expect.objectContaining({
    recipeId: 'spell_use',
    focusRefs: [{ kind: 'spell', id: 'ember_dart' }],
    records: expect.arrayContaining([
      expect.objectContaining({ kind: 'spell', id: 'ember_dart' }),
      expect.objectContaining({ kind: 'class', id: 'mage' })
    ]),
    rulesSections: expect.arrayContaining([
      expect.objectContaining({ sectionId: 'spellcasting_basics' })
    ]),
    relationships: expect.arrayContaining([
      expect.objectContaining({
        kind: 'available_to',
        source: { kind: 'spell', id: 'ember_dart' },
        target: { kind: 'class', id: 'mage' }
      })
    ])
  }));
});
```

- [ ] **Step 2: Run the service tests to verify the index is still incomplete**

Run:

```bash
./node_modules/.bin/vitest run tests/rules/rules-service.test.ts
```

Expected: FAIL because the current service only supports section FTS search.

- [ ] **Step 3: Add the migration and implement indexed compendium retrieval**

Create `src/db/migrations/0015_rules_compendium_foundation.sql`:

```sql
ALTER TABLE rules_sections ADD COLUMN summary TEXT;
ALTER TABLE rules_sections ADD COLUMN section_type TEXT;
ALTER TABLE rules_sections ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE rules_sections ADD COLUMN linked_rules_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE rules_sections ADD COLUMN relationships_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE rules_sections ADD COLUMN source_json TEXT NOT NULL DEFAULT '[]';

DROP TABLE IF EXISTS rules_sections_fts;
CREATE VIRTUAL TABLE rules_sections_fts
USING fts5(pack_id UNINDEXED, section_id UNINDEXED, title, summary, text);

CREATE TABLE IF NOT EXISTS compendium_records (
  pack_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  record_id TEXT NOT NULL,
  name TEXT NOT NULL,
  aliases_json TEXT NOT NULL,
  summary TEXT NOT NULL,
  text TEXT,
  tags_json TEXT NOT NULL,
  linked_rules_json TEXT NOT NULL,
  relationships_json TEXT NOT NULL,
  source_json TEXT NOT NULL,
  data_json TEXT NOT NULL,
  PRIMARY KEY (pack_id, kind, record_id)
);

CREATE TABLE IF NOT EXISTS compendium_facets (
  pack_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  record_id TEXT NOT NULL,
  facet_key TEXT NOT NULL,
  facet_type TEXT NOT NULL,
  scalar_value TEXT,
  number_value REAL,
  boolean_value INTEGER,
  PRIMARY KEY (pack_id, kind, record_id, facet_key, scalar_value, number_value, boolean_value)
);

CREATE TABLE IF NOT EXISTS compendium_relationships (
  pack_id TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  source_id TEXT NOT NULL,
  relationship_kind TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  qualifiers_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_compendium_records_name
  ON compendium_records (pack_id, kind, name);
CREATE INDEX IF NOT EXISTS idx_compendium_facets_lookup
  ON compendium_facets (pack_id, kind, facet_key, scalar_value, number_value, boolean_value);
CREATE INDEX IF NOT EXISTS idx_compendium_relationships_forward
  ON compendium_relationships (pack_id, source_kind, source_id, relationship_kind);
CREATE INDEX IF NOT EXISTS idx_compendium_relationships_reverse
  ON compendium_relationships (pack_id, target_kind, target_id, relationship_kind);

CREATE VIRTUAL TABLE IF NOT EXISTS compendium_records_fts
USING fts5(pack_id UNINDEXED, kind UNINDEXED, record_id UNINDEXED, name, aliases, summary, text);
```

Modify `src/rules/rules-service.ts`:

```ts
type CompendiumLookupInput = {
  packId: string;
  kind: string;
  idOrName: string;
};

type CompendiumFilter = {
  key: string;
  equals: string | number | boolean;
};

type GetRelatedInput = {
  packId: string;
  ref: { kind: string; id: string };
  direction?: 'outbound' | 'reverse';
  relationshipKinds?: string[];
  targetKinds?: string[];
  limit?: number;
};

type BuildPlayBundleInput = {
  packId: string;
  recipeId: string;
  focusRefs: Array<{ kind: string; id: string }>;
};

export function createRulesService(db: GameDb) {
  const bundleRecipeIndex = new Map<
    string,
    Map<
      string,
      {
        id: string;
        seedKinds: string[];
        includeDirectLinkedRules: boolean;
        relationshipKinds: string[];
        allowFollowupHop: boolean;
        maxRecords: number;
        maxRulesSections: number;
        maxRelationships: number;
      }
    >
  >();
  const insertCompendiumRecord = db.prepare(
    `INSERT OR REPLACE INTO compendium_records
      (pack_id, kind, record_id, name, aliases_json, summary, text, tags_json, linked_rules_json, relationships_json, source_json, data_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertCompendiumFacet = db.prepare(
    `INSERT INTO compendium_facets
      (pack_id, kind, record_id, facet_key, facet_type, scalar_value, number_value, boolean_value)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertCompendiumRelationship = db.prepare(
    `INSERT INTO compendium_relationships
      (pack_id, source_kind, source_id, relationship_kind, target_kind, target_id, qualifiers_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const insertCompendiumFts = db.prepare(
    `INSERT INTO compendium_records_fts (pack_id, kind, record_id, name, aliases, summary, text)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  const getCompendiumById = db.prepare(
    `SELECT * FROM compendium_records
     WHERE pack_id = ? AND kind = ? AND record_id = ?`
  );
  const getRuleSectionById = db.prepare(
    `SELECT pack_id AS packId, section_id AS sectionId, title, text
     FROM rules_sections
     WHERE pack_id = ? AND section_id = ?`
  );
  const getCompendiumByName = db.prepare(
    `SELECT * FROM compendium_records
     WHERE pack_id = ? AND kind = ? AND lower(name) = lower(?)
        OR (pack_id = ? AND kind = ? AND aliases_json LIKE ?)
     LIMIT 1`
  );
  const listCompendiumRowsByKind = db.prepare(
    `SELECT *
     FROM compendium_records
     WHERE pack_id = ? AND kind = ?
     ORDER BY name COLLATE NOCASE ASC`
  );
  const searchCompendiumRowsByText = db.prepare(
    `SELECT records.*
     FROM compendium_records_fts fts
     JOIN compendium_records records
       ON records.pack_id = fts.pack_id
      AND records.kind = fts.kind
      AND records.record_id = fts.record_id
     WHERE fts.pack_id = ?
       AND fts.kind = ?
       AND compendium_records_fts MATCH ?
     ORDER BY rank`
  );
  const listStringFacetMatches = db.prepare(
    `SELECT record_id AS recordId
     FROM compendium_facets
     WHERE pack_id = ? AND kind = ? AND facet_key = ? AND scalar_value = ?`
  );
  const listNumberFacetMatches = db.prepare(
    `SELECT record_id AS recordId
     FROM compendium_facets
     WHERE pack_id = ? AND kind = ? AND facet_key = ? AND number_value = ?`
  );
  const listBooleanFacetMatches = db.prepare(
    `SELECT record_id AS recordId
     FROM compendium_facets
     WHERE pack_id = ? AND kind = ? AND facet_key = ? AND boolean_value = ?`
  );
  const listOutboundRelationships = db.prepare(
    `SELECT relationship_kind AS relationshipKind, source_kind AS sourceKind, source_id AS sourceId, target_kind AS targetKind, target_id AS targetId, qualifiers_json AS qualifiersJson
     FROM compendium_relationships
     WHERE pack_id = ? AND source_kind = ? AND source_id = ?
     ORDER BY relationship_kind, target_kind, target_id`
  );
  const listReverseRelationships = db.prepare(
    `SELECT relationship_kind AS relationshipKind, source_kind AS sourceKind, source_id AS sourceId, target_kind AS targetKind, target_id AS targetId, qualifiers_json AS qualifiersJson
     FROM compendium_relationships
     WHERE pack_id = ? AND target_kind = ? AND target_id = ?
     ORDER BY relationship_kind, source_kind, source_id`
  );

  function materializeRecord(row: any) {
    return {
      kind: row.kind,
      id: row.record_id,
      name: row.name,
      aliases: JSON.parse(row.aliases_json),
      summary: row.summary,
      text: row.text ?? undefined,
      tags: JSON.parse(row.tags_json),
      linkedRules: JSON.parse(row.linked_rules_json),
      relationships: JSON.parse(row.relationships_json),
      source: JSON.parse(row.source_json),
      data: JSON.parse(row.data_json)
    };
  }

  function getRelatedRecords(input: GetRelatedInput) {
    const rows = (
      input.direction === 'reverse'
        ? listReverseRelationships.all(input.packId, input.ref.kind, input.ref.id)
        : listOutboundRelationships.all(input.packId, input.ref.kind, input.ref.id)
    ) as Array<{
      relationshipKind: string;
      sourceKind: string;
      sourceId: string;
      targetKind: string;
      targetId: string;
      qualifiersJson: string;
    }>;

    return rows
      .filter((row) =>
        (input.relationshipKinds?.includes(row.relationshipKind) ?? true) &&
        (input.targetKinds?.includes(
          input.direction === 'reverse' ? row.sourceKind : row.targetKind
        ) ?? true)
      )
      .slice(0, input.limit ?? 20)
      .map((row) => {
        const relatedRow =
          input.direction === 'reverse'
            ? getCompendiumById.get(input.packId, row.sourceKind, row.sourceId)
            : getCompendiumById.get(input.packId, row.targetKind, row.targetId);

        if (!relatedRow) {
          return null;
        }

        return {
          relationship: {
            kind: row.relationshipKind,
            source: { kind: row.sourceKind, id: row.sourceId },
            target: { kind: row.targetKind, id: row.targetId },
            qualifiers: JSON.parse(row.qualifiersJson)
          },
          record: materializeRecord(relatedRow)
        };
      })
      .filter((value): value is NonNullable<typeof value> => value !== null);
  }

  return {
    search(term: string, options: RulesSearchOptions = {}): RulesSectionResult[] {
      if (term.trim() === '') {
        return [];
      }

      const normalizedTerm = normalizeSearchTerm(term);

      try {
        return (options.packId
          ? searchSectionsByPack.all(options.packId, normalizedTerm)
          : searchSections.all(normalizedTerm)) as RulesSectionResult[];
      } catch (error) {
        if (isInvalidSearchTermError(error)) {
          return [];
        }

        throw error;
      }
    },
    getCompendiumEntry(input: CompendiumLookupInput) {
      const exact = getCompendiumById.get(input.packId, input.kind, input.idOrName);
      if (exact) {
        return materializeRecord(exact);
      }

      const byName = getCompendiumByName.get(
        input.packId,
        input.kind,
        input.idOrName,
        input.packId,
        input.kind,
        `%${JSON.stringify(input.idOrName).slice(1, -1)}%`
      );

      return byName ? materializeRecord(byName) : null;
    },
    searchCompendium(input: {
      packId: string;
      kind: string;
      query?: string;
      filters?: CompendiumFilter[];
    }) {
      const baseRows = (
        input.query
          ? searchCompendiumRowsByText.all(
              input.packId,
              input.kind,
              normalizeSearchTerm(input.query)
            )
          : listCompendiumRowsByKind.all(input.packId, input.kind)
      ) as Array<{ record_id: string } & Record<string, unknown>>;

      let allowedIds = new Set(baseRows.map((row) => row.record_id));

      for (const filter of input.filters ?? []) {
        const filterRows =
          typeof filter.equals === 'number'
            ? listNumberFacetMatches.all(input.packId, input.kind, filter.key, filter.equals)
            : typeof filter.equals === 'boolean'
              ? listBooleanFacetMatches.all(
                  input.packId,
                  input.kind,
                  filter.key,
                  filter.equals ? 1 : 0
                )
              : listStringFacetMatches.all(
                  input.packId,
                  input.kind,
                  filter.key,
                  String(filter.equals)
                );
        const filterIds = new Set(
          (filterRows as Array<{ recordId: string }>).map((row) => row.recordId)
        );

        allowedIds = new Set(
          [...allowedIds].filter((recordId) => filterIds.has(recordId))
        );
      }

      return baseRows
        .filter((row) => allowedIds.has(row.record_id))
        .map((row) => materializeRecord(row));
    },
    getRelated(input: GetRelatedInput) {
      return getRelatedRecords(input);
    },
    buildPlayBundle(input: BuildPlayBundleInput) {
      const recipe = bundleRecipeIndex.get(input.packId)?.get(input.recipeId);

      if (!recipe) {
        return null;
      }

      const seedRecords = input.focusRefs
        .map((ref) => getCompendiumById.get(input.packId, ref.kind, ref.id))
        .filter((row): row is NonNullable<typeof row> => !!row)
        .map((row) => materializeRecord(row))
        .slice(0, recipe.maxRecords);
      const related = seedRecords
        .flatMap((record) =>
          getRelatedRecords({
            packId: input.packId,
            ref: { kind: record.kind, id: record.id },
            relationshipKinds: recipe.relationshipKinds,
            limit: recipe.maxRelationships
          })
        )
        .slice(0, recipe.maxRelationships);
      const ruleIds = new Set<string>();

      if (recipe.includeDirectLinkedRules) {
        for (const record of seedRecords) {
          for (const ref of record.linkedRules) {
            if (ref.kind === 'rules_section') {
              ruleIds.add(ref.id);
            }
          }
        }
      }

      const rulesSections = [...ruleIds]
        .map((ruleId) => getRuleSectionById.get(input.packId, ruleId))
        .filter((row): row is RulesSectionResult => !!row)
        .slice(0, recipe.maxRulesSections);
      const relatedRecords = related
        .map((entry) => entry.record)
        .slice(0, Math.max(0, recipe.maxRecords - seedRecords.length));

      return {
        recipeId: recipe.id,
        focusRefs: input.focusRefs,
        records: [...seedRecords, ...relatedRecords],
        rulesSections,
        relationships: related.map((entry) => entry.relationship)
      };
    }
  };
}
```

- [ ] **Step 4: Run the service tests and the focused database regression tests**

Run:

```bash
./node_modules/.bin/vitest run tests/rules/rules-service.test.ts tests/db/game-db.test.ts -t "rules|indexed"
```

Expected: PASS for rules indexing/retrieval tests and no migration regressions.

- [ ] **Step 5: Commit the indexed retrieval slice**

```bash
git add src/db/migrations/0015_rules_compendium_foundation.sql src/rules/rules-service.ts tests/rules/rules-service.test.ts
git commit -m "feat: index normalized compendium retrieval surfaces"
```

## Task 4: Expose Compendium Retrieval Through Deterministic GM Tools

**Files:**
- Modify: `src/engine/tool-registry.ts`
- Modify: `src/engine/persistent-tool-registry.ts`
- Modify: `src/app/bootstrap.ts`
- Modify: `src/gm/instructions.ts`
- Modify: `tests/engine/tool-registry.test.ts`
- Modify: `tests/engine/persistent-tool-registry.test.ts`
- Modify: `tests/app/live-session.test.ts`
- Modify: `tests/gm/codex-gm.test.ts`

- [ ] **Step 1: Write failing tests for the new tool names and active-pack wiring**

Modify `tests/engine/tool-registry.test.ts`:

```ts
it('routes compendium entry lookup, search, related traversal, and play bundles', async () => {
  const registry = createToolRegistry({
    lookupRule: async () => null,
    getCompendiumEntry: async (input) => ({ tool: 'getCompendiumEntry', input }),
    searchCompendium: async (input) => ({ tool: 'searchCompendium', input }),
    getRelatedCompendium: async (input) => ({ tool: 'getRelatedCompendium', input }),
    buildPlayRulesBundle: async (input) => ({ tool: 'buildPlayRulesBundle', input }),
    loadScene: async () => DEFAULT_SCENE_STATE,
    saveScene: async () => undefined,
    saveCheckpoint: async () => 'cp_1',
    loadCheckpoint: async () => null,
    listCharacters: async () => [],
    exportCharacter: async () => ({ filePath: '/tmp/pc.yaml' }),
    reloadCharacter: async () => ({ ok: true as const }),
    ...createResolutionStubs()
  });

  await expect(registry.execute('get_compendium_entry', {
    kind: 'spell',
    idOrName: 'Ember Dart'
  })).resolves.toEqual({
    tool: 'getCompendiumEntry',
    input: { kind: 'spell', idOrName: 'Ember Dart' }
  });

  await expect(registry.execute('build_play_rules_bundle', {
    recipeId: 'spell_use',
    focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
  })).resolves.toEqual({
    tool: 'buildPlayRulesBundle',
    input: {
      recipeId: 'spell_use',
      focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
    }
  });
});
```

Modify `tests/engine/persistent-tool-registry.test.ts`:

```ts
it('scopes compendium tools to the campaign pinned module pack', async () => {
  const registry = createPersistentToolRegistry({
    campaignId: campaignId,
    dataFile,
    systemsRoot,
    systemId: 'example-fantasy',
    systemVersion: '0.2.0',
    sessionId
  });

  await expect(registry.execute('get_compendium_entry', {
    kind: 'spell',
    idOrName: 'Ember Dart'
  })).resolves.toEqual(expect.objectContaining({
    kind: 'spell',
    id: 'ember_dart'
  }));

  await expect(registry.execute('build_play_rules_bundle', {
    recipeId: 'spell_use',
    focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
  })).resolves.toEqual(expect.objectContaining({
    recipeId: 'spell_use',
    focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
  }));
});
```

Modify `tests/gm/codex-gm.test.ts`:

```ts
expect(createClient).toHaveBeenCalledWith(
  subscriptionConfig,
  expect.objectContaining({
    config: expect.objectContaining({
      developer_instructions: expect.stringContaining('rules lookup'),
      mcp_servers: expect.any(Object)
    })
  })
);
```

Modify `tests/app/live-session.test.ts` with one focused regression:

```ts
it('keeps /rules pack-scoped after compendium indexing is enabled', async () => {
  const dataDir = await createTempDir();
  const session = createLiveSession(
    {
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    },
    {
      runNarration: async () => 'unused'
    }
  );

  await expect(session.handleInput('/rules initiative')).resolves.toEqual({
    output: 'Rule: Initiative (initiative)'
  });
  expect(session.listEvents(10)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: 'rules_lookup',
        payload: expect.objectContaining({ query: 'initiative' })
      })
    ])
  );
});
```

- [ ] **Step 2: Run the tool and runtime tests to expose the missing tool surface**

Run:

```bash
./node_modules/.bin/vitest run tests/engine/tool-registry.test.ts tests/engine/persistent-tool-registry.test.ts tests/app/live-session.test.ts tests/gm/codex-gm.test.ts
```

Expected: FAIL because the tool registry does not yet expose the compendium tools.

- [ ] **Step 3: Implement the tool registry, persistent registry, bootstrap wiring, and GM instructions**

Modify `src/engine/tool-registry.ts`:

```ts
export type GetCompendiumEntryToolInput = {
  kind: string;
  idOrName: string;
};

export type SearchCompendiumToolInput = {
  kind: string;
  query?: string;
  filters?: Array<{ key: string; equals: string | number | boolean }>;
};

export type GetRelatedCompendiumToolInput = {
  ref: { kind: string; id: string };
  direction?: 'outbound' | 'reverse';
  relationshipKinds?: string[];
  targetKinds?: string[];
  limit?: number;
};

export type BuildPlayRulesBundleToolInput = {
  recipeId: string;
  focusRefs: Array<{ kind: string; id: string }>;
};

// Add these optional dependencies inside the existing ToolDeps type:
getCompendiumEntry?: (input: GetCompendiumEntryToolInput) => Promise<unknown>;
searchCompendium?: (input: SearchCompendiumToolInput) => Promise<unknown>;
getRelatedCompendium?: (input: GetRelatedCompendiumToolInput) => Promise<unknown>;
buildPlayRulesBundle?: (input: BuildPlayRulesBundleToolInput) => Promise<unknown>;

// Add these switch branches inside createToolRegistry(...).execute():
case 'get_compendium_entry':
  if (!deps.getCompendiumEntry) {
    throw new Error('Compendium tool not configured: get_compendium_entry');
  }
  return deps.getCompendiumEntry({
    kind: String(input.kind),
    idOrName: String(input.idOrName)
  });

case 'search_compendium':
  if (!deps.searchCompendium) {
    throw new Error('Compendium tool not configured: search_compendium');
  }
  return deps.searchCompendium({
    kind: String(input.kind),
    ...(input.query ? { query: String(input.query) } : {}),
    ...(Array.isArray(input.filters) ? { filters: input.filters as SearchCompendiumToolInput['filters'] } : {})
  });

case 'get_related_compendium':
  if (!deps.getRelatedCompendium) {
    throw new Error('Compendium tool not configured: get_related_compendium');
  }
  return deps.getRelatedCompendium({
    ref: input.ref as GetRelatedCompendiumToolInput['ref'],
    direction: (input.direction as 'outbound' | 'reverse' | undefined) ?? 'outbound',
    relationshipKinds: Array.isArray(input.relationshipKinds) ? input.relationshipKinds.map(String) : undefined,
    targetKinds: Array.isArray(input.targetKinds) ? input.targetKinds.map(String) : undefined,
    limit: input.limit === undefined ? undefined : Number(input.limit)
  });

case 'build_play_rules_bundle':
  if (!deps.buildPlayRulesBundle) {
    throw new Error('Compendium tool not configured: build_play_rules_bundle');
  }
  return deps.buildPlayRulesBundle({
    recipeId: String(input.recipeId),
    focusRefs: Array.isArray(input.focusRefs) ? input.focusRefs as BuildPlayRulesBundleToolInput['focusRefs'] : []
  });
```

Modify `src/engine/persistent-tool-registry.ts`:

```ts
const rulesPack = createRulesPackFromModule(system);
const rulesPackId = rulesPack.id;
rules.indexPack(rulesPack);

return createToolRegistry({
  lookupRule: async (query) => {
    const hits = rules.search(query, { packId: rulesPackId }).slice(0, 5);
    eventLog.append(options.sessionId, 'rules_lookup', { query });
    return hits;
  },
  getCompendiumEntry: async (input) =>
    rules.getCompendiumEntry({
      packId: rulesPackId,
      kind: input.kind,
      idOrName: input.idOrName
    }),
  searchCompendium: async (input) =>
    rules.searchCompendium({
      packId: rulesPackId,
      kind: input.kind,
      query: input.query,
      filters: input.filters
    }),
  getRelatedCompendium: async (input) =>
    rules.getRelated({
      packId: rulesPackId,
      ref: input.ref,
      direction: input.direction,
      relationshipKinds: input.relationshipKinds,
      targetKinds: input.targetKinds,
      limit: input.limit
    }),
  buildPlayRulesBundle: async (input) =>
    rules.buildPlayBundle({
      packId: rulesPackId,
      recipeId: input.recipeId,
      focusRefs: input.focusRefs
    }),
  loadScene: async () => coerceSceneState(session.sceneJson),
  saveScene: async (sceneInput) => {
    sessions.updateScene(options.sessionId, sceneInput);
  },
  saveCheckpoint: async (label) =>
    checkpointService.save(label, buildCheckpointSnapshot({ session, eventLog, characters })),
  loadCheckpoint: async (checkpointId) => checkpointService.load(checkpointId),
  listCharacters: async () => listScopedCharacterSummaries(),
  exportCharacter: async ({ characterId }) => {
    assertScopedCharacter(characterId);
    return characterService.exportCharacter({ campaignId: options.campaignId, characterId });
  },
  reloadCharacter: async ({ characterId }) => {
    assertScopedCharacter(characterId);
    characterService.reloadCharacter({ campaignId: options.campaignId, characterId });
    return { ok: true as const };
  },
  ...runtimeToolAdapter,
  ...narrativeToolAdapter,
  getCadenceState: async () => cadenceProjector.project(options.campaignId),
  executeCadence: async (input) => cadenceService.execute({ campaignId: options.campaignId, command: input }),
  resolveCheck: async (input) => resolutionService.resolveCheck(input),
  resolveSave: async (input) => resolutionService.resolveSave(input),
  resolveAttack: async (input) => resolutionService.resolveAttack(input),
  resolveContest: async (input) => resolutionService.resolveContest(input)
});
```

Modify `src/app/bootstrap.ts`:

```ts
const rulesPack = createRulesPackFromModule(initialResources.system);
const rulesPackId = rulesPack.id;
rules.indexPack(rulesPack);

const registry = createToolRegistry({
  lookupRule: async (query) => {
    const hits = rules.search(query, { packId: rulesPackId }).slice(0, 5);
    eventLog.append(sessionId, 'rules_lookup', { query });
    return hits;
  },
  getCompendiumEntry: async (input) =>
    rules.getCompendiumEntry({
      packId: rulesPackId,
      kind: input.kind,
      idOrName: input.idOrName
    }),
  searchCompendium: async (input) =>
    rules.searchCompendium({
      packId: rulesPackId,
      kind: input.kind,
      query: input.query,
      filters: input.filters
    }),
  getRelatedCompendium: async (input) =>
    rules.getRelated({
      packId: rulesPackId,
      ref: input.ref,
      direction: input.direction,
      relationshipKinds: input.relationshipKinds,
      targetKinds: input.targetKinds,
      limit: input.limit
    }),
  buildPlayRulesBundle: async (input) =>
    rules.buildPlayBundle({
      packId: rulesPackId,
      recipeId: input.recipeId,
      focusRefs: input.focusRefs
    }),
  loadScene,
  saveScene,
  saveCheckpoint,
  loadCheckpoint: async (checkpointId) => checkpointService.load(checkpointId),
  listCharacters: async () => listCharacterSummaries(),
  exportCharacter: async ({ characterId }) =>
    characterService.exportCharacter({ campaignId, characterId }),
  reloadCharacter: async ({ characterId }) => {
    characterService.reloadCharacter({ campaignId, characterId });
    return { ok: true as const };
  },
  ...runtimeToolAdapter,
  ...narrativeToolAdapter,
  getCadenceState: async () => cadenceProjector.project(campaignId),
  executeCadence: async (input) => cadenceService.execute({ campaignId, command: input }),
  resolveCheck: async (input) => resolutionService.resolveCheck(input),
  resolveSave: async (input) => resolutionService.resolveSave(input),
  resolveAttack: async (input) => resolutionService.resolveAttack(input),
  resolveContest: async (input) => resolutionService.resolveContest(input)
});
```

Modify `src/gm/instructions.ts`:

```ts
Use tools for every durable state change, rules lookup, compendium lookup, play-bundle lookup, or checkpoint.
```

- [ ] **Step 4: Run the integration tests and one targeted GM runtime test**

Run:

```bash
./node_modules/.bin/vitest run tests/engine/tool-registry.test.ts tests/engine/persistent-tool-registry.test.ts tests/app/live-session.test.ts tests/gm/codex-gm.test.ts
```

Expected: PASS with the new compendium tool surface available and existing `/rules` behavior preserved.

- [ ] **Step 5: Commit the GM-facing tool slice**

```bash
git add src/engine/tool-registry.ts src/engine/persistent-tool-registry.ts src/app/bootstrap.ts src/gm/instructions.ts tests/engine/tool-registry.test.ts tests/engine/persistent-tool-registry.test.ts tests/app/live-session.test.ts tests/gm/codex-gm.test.ts
git commit -m "feat: expose compendium retrieval through deterministic gm tools"
```

## Task 5: Refresh Fixture Content, Docs, And Final Verification

**Files:**
- Modify: `systems/example-fantasy/0.2.0/compendium/records.yaml`
- Modify: `systems/example-fantasy/0.2.0/compendium/recipes.yaml`
- Modify: `README.md`
- Modify: `docs/current-state.md`

- [ ] **Step 1: Add the minimal fixture content needed by the runtime and docs tests**

Update `systems/example-fantasy/0.2.0/compendium/records.yaml`:

```yaml
records:
  - kind: class
    id: mage
    name: Mage
    summary: A disciplined arcane caster.
    facets:
      - key: role
        type: string
        value: caster
    relationships:
      - kind: offers_spell
        target:
          kind: spell
          id: ember_dart
        qualifiers:
          - key: access_mode
            type: string
            value: prepared
    linkedRules: []
    source:
      - sourceId: core
        citation: Example Fantasy Core
    data:
      hitDie: d6
  - kind: spell
    id: ember_dart
    name: Ember Dart
    aliases: [ember-dart]
    summary: A quick burst of fire.
    text: You hurl a mote of fire at a visible foe.
    facets:
      - key: level
        type: number
        value: 1
      - key: school
        type: string
        value: evocation
    relationships:
      - kind: available_to
        target:
          kind: class
          id: mage
        qualifiers:
          - key: access_mode
            type: string
            value: prepared
    linkedRules:
      - kind: rules_section
        id: ability_checks
    source:
      - sourceId: core
        citation: Example Fantasy Core
    data:
      damage: 1d6 fire
```

Update `systems/example-fantasy/0.2.0/compendium/recipes.yaml`:

```yaml
recipes:
  - id: spell_use
    seedKinds: [spell]
    includeDirectLinkedRules: true
    relationshipKinds: [available_to]
    allowFollowupHop: false
    maxRecords: 4
    maxRulesSections: 4
    maxRelationships: 4
```

- [ ] **Step 2: Refresh the public docs to describe the shipped foundation accurately**

Modify `README.md`:

```md
- pack-scoped local rules indexing
- normalized compendium retrieval surfaces for active modules
- deterministic GM tools for exact compendium lookup, search, relationship traversal, and play-bundle assembly
```

Modify `docs/current-state.md`:

```md
### Rules And Modules

- load enriched rules-section documents from system modules
- validate optional normalized compendium bundles declared in `module.yaml`
- index rules sections and compendium records into SQLite
- keep rules and compendium retrieval scoped to the active module pack
- expose deterministic compendium retrieval and play-bundle tools to the GM runtime
```

- [ ] **Step 3: Run the focused verification stack before the final full pass**

Run:

```bash
./node_modules/.bin/vitest run tests/rules/types.test.ts tests/modules/module-loader.test.ts tests/modules/module-check.test.ts tests/rules/rules-service.test.ts tests/engine/tool-registry.test.ts tests/engine/persistent-tool-registry.test.ts tests/app/live-session.test.ts tests/gm/codex-gm.test.ts
```

Expected: PASS across the rules/compendium contract, loader, service, and GM integration surfaces.

- [ ] **Step 4: Run the full repo verification**

Run:

```bash
npm run check
npm test
```

Expected:

- `npm run check`: PASS
- `npm test`: PASS

- [ ] **Step 5: Commit the fixture and documentation slice**

```bash
git add systems/example-fantasy/0.2.0/compendium/records.yaml systems/example-fantasy/0.2.0/compendium/recipes.yaml README.md docs/current-state.md
git commit -m "docs: describe rules and compendium foundation runtime"
```

## Self-Review

### Spec coverage

- Rules-section envelope: covered in Task 1 and Task 2.
- Compendium-record envelope: covered in Task 1 and Task 2.
- Pack-scoped refs and identity: covered in Task 1 schema work, Task 2 validation, and Task 3 indexing.
- Relationship model: covered in Task 1 schema work, Task 2 validation, and Task 3 traversal.
- Retrieval surfaces: covered in Task 3 and Task 4.
- Play-bundle model: covered in Task 3 and Task 4.
- Source attribution: covered in Task 1 and Task 2.
- Core/module/authored-data ownership: reflected in the manifest block, loader, indexer, and fixture module split.
- Conditional `subclass`/`feat` rule: not implemented in runtime here because this epic only adds the retrieval foundation; the plan leaves their actual records to the later `dnd5e-basic` content slice while preserving stable-kind support.
- `condition` boundary vs effect runtime: covered by allowing stable non-compendium refs such as `effect` and validating explicit authored links in Task 2; concrete `condition` data remains content work for the D&D slice.

### Placeholder scan

- No `TODO`, `TBD`, or “implement later” placeholders remain.
- Every code-changing step includes concrete code.
- Every test-running step includes an exact command.

### Type consistency

- The plan consistently uses:
  - `compendium` as the manifest block name
  - `get_compendium_entry`
  - `search_compendium`
  - `get_related_compendium`
  - `build_play_rules_bundle`
- Cross-record facts are consistently relationships, not facets.
- Scalar filtering is consistently facet-only.
