# Derived Values And Progression Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a Phase 1 advancement-and-derived-state subsystem that keeps `moduleSheet` canonical, persists rebuildable typed derived outputs in dedicated storage, and replaces `derivedCache` only as a compatibility mirror through a platform-invoked D&D-targeted provider.

**Architecture:** Introduce a focused `src/advancement-derived-state/` subsystem for provider config loading, built-in provider selection, compile/staleness logic, and projection persistence. Wire that subsystem into module loading, character create/import/reload, and startup repair, but keep current resolution and resource pointer consumers working through provider-owned `derivedCache` compatibility output rather than a universal formula engine.

**Tech Stack:** TypeScript, Node.js 22, `better-sqlite3`, `yaml`, `zod`, `vitest`, existing module validation and character-runtime plumbing

---

## Scope Check

This is one implementation plan, not multiple plans.

The work spans several files, but it is one delivery chain:

- module contract and config loading
- derived-state persistence
- provider compile/staleness logic
- character write-path integration
- startup repair integration

These pieces are tightly coupled by the same runtime contract, so splitting them into separate plans would create more coordination cost than clarity.

This plan intentionally stops before:

- a real playable `systems/dnd5e-basic/1.0.0/` module
- Agent1-owned rules/compendium record-envelope design
- inventory, powers, creature runtime state
- any generic scripting or formula engine
- changing current resolution/resource authoring away from `derived_cache` pointers

## File Map

### Capability and module contract

- Modify: `src/capabilities/types.ts`
- Create: `src/advancement-derived-state/types.ts`
- Create: `src/advancement-derived-state/config-loader.ts`
- Modify: `src/modules/types.ts`
- Modify: `src/modules/validation.ts`

### Derived-state persistence

- Create: `src/db/migrations/0015_character_derived_state.sql`
- Create: `src/db/repositories/character-derived-state-repository.ts`

### Provider subsystem

- Create: `src/advancement-derived-state/provider-registry.ts`
- Create: `src/advancement-derived-state/providers/dnd5e-srd-v1.ts`
- Create: `src/advancement-derived-state/service.ts`
- Create: `src/advancement-derived-state/runtime-repair.ts`

### Character-runtime integration

- Create: `src/characters/summary.ts`
- Modify: `src/characters/service.ts`
- Modify: `src/app/bootstrap.ts`
- Modify: `src/engine/persistent-tool-registry.ts`

### Tests

- Modify: `tests/capabilities/types.test.ts`
- Create: `tests/advancement-derived-state/config-loader.test.ts`
- Create: `tests/db/character-derived-state-repository.test.ts`
- Create: `tests/advancement-derived-state/dnd5e-srd-v1.test.ts`
- Create: `tests/advancement-derived-state/service.test.ts`
- Create: `tests/advancement-derived-state/runtime-repair.test.ts`
- Modify: `tests/modules/module-loader.test.ts`
- Modify: `tests/characters/service.test.ts`

## Task 1: Add The Capability And Module Contract

**Files:**
- Modify: `src/capabilities/types.ts:14-111`
- Create: `src/advancement-derived-state/types.ts`
- Create: `src/advancement-derived-state/config-loader.ts`
- Modify: `src/modules/types.ts:1-146`
- Modify: `src/modules/validation.ts:244-350,560-700`
- Modify: `tests/capabilities/types.test.ts`
- Modify: `tests/modules/module-loader.test.ts`
- Create: `tests/advancement-derived-state/config-loader.test.ts`

- [ ] **Step 1: Write the failing contract tests**

Add this coverage to `tests/capabilities/types.test.ts`:

```ts
  it('requires advancement-derived-state config when the family is declared', () => {
    expect(
      capabilityDeclarationSchema.parse({
        families: ['advancement_derived_actor_state'],
        advancementDerivedActorState: {
          provider: 'dnd5e_srd_v1',
          config: 'capabilities/advancement-derived-state.yaml'
        }
      })
    ).toEqual({
      families: ['advancement_derived_actor_state'],
      advancementDerivedActorState: {
        provider: 'dnd5e_srd_v1',
        config: 'capabilities/advancement-derived-state.yaml'
      }
    });

    expect(() =>
      capabilityDeclarationSchema.parse({
        advancementDerivedActorState: {
          provider: 'dnd5e_srd_v1',
          config: 'capabilities/advancement-derived-state.yaml'
        }
      })
    ).toThrowError(/advancement_derived_actor_state/i);
  });

  it('requires derived-output metadata and rejects duplicate non-access ids', () => {
    expect(
      derivedOutputDocumentSchema.parse({
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 2,
        compiledAt: '2026-04-20T12:00:00.000Z',
        outputs: [
          {
            kind: 'access_ref',
            id: 'granted_feature',
            ref: { kind: 'feature', id: 'fighting_style' }
          },
          {
            kind: 'access_ref',
            id: 'granted_feature',
            ref: { kind: 'feature', id: 'second_wind' }
          }
        ]
      })
    ).toEqual(
      expect.objectContaining({
        providerId: 'dnd5e_srd_v1',
        sourceSheetVersion: 2
      })
    );

    expect(() =>
      derivedOutputDocumentSchema.parse({
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 2,
        compiledAt: '2026-04-20T12:00:00.000Z',
        outputs: [
          { kind: 'numeric_value', id: 'proficiency_bonus', value: 2 },
          { kind: 'numeric_value', id: 'proficiency_bonus', value: 3 }
        ]
      })
    ).toThrowError(/Duplicate derived output id: proficiency_bonus/);
  });
```

Create `tests/advancement-derived-state/config-loader.test.ts`:

```ts
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadAdvancementDerivedActorStateConfig } from '../../src/advancement-derived-state/config-loader.js';

describe('loadAdvancementDerivedActorStateConfig', () => {
  it('loads lookup-role-based provider config', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'derived-config-'));
    const file = path.join(root, 'advancement-derived-state.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      file,
      [
        'canonicalAdvancementPath: /mechanics/advancement',
        'lookupRoles:',
        '  classTrackSource: required',
        '  subclassOptionSource: optional',
        '  breakpointResolution: required',
        '  progressionScaling: required',
        '  grantedFeatureResolution: required',
        'compatibility:',
        '  derivedCacheLayout: dnd5e_srd_v1'
      ].join('\\n'),
      'utf8'
    );

    expect(loadAdvancementDerivedActorStateConfig(file)).toEqual({
      canonicalAdvancementPath: '/mechanics/advancement',
      lookupRoles: {
        classTrackSource: 'required',
        subclassOptionSource: 'optional',
        breakpointResolution: 'required',
        progressionScaling: 'required',
        grantedFeatureResolution: 'required'
      },
      compatibility: {
        derivedCacheLayout: 'dnd5e_srd_v1'
      }
    });
  });
});
```

Add this module-loader test to `tests/modules/module-loader.test.ts`:

```ts
  it('loads advancement-derived-state provider config without hardcoding authored kind ids', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - advancement_derived_actor_state',
        '  advancementDerivedActorState:',
        '    provider: dnd5e_srd_v1',
        '    config: capabilities/advancement-derived-state.yaml'
      ]
    });

    const capabilitiesRoot = path.join(moduleRoot, 'capabilities');
    mkdirSync(capabilitiesRoot, { recursive: true });
    writeFileSync(
      path.join(capabilitiesRoot, 'advancement-derived-state.yaml'),
      [
        'canonicalAdvancementPath: /mechanics/advancement',
        'lookupRoles:',
        '  classTrackSource: required',
        '  breakpointResolution: required',
        '  progressionScaling: required',
        '  grantedFeatureResolution: required',
        'compatibility:',
        '  derivedCacheLayout: dnd5e_srd_v1'
      ].join('\\n'),
      'utf8'
    );

    const system = loadSystemModule(pathToFileURL(moduleRoot + path.sep));

    expect(system.advancementDerivedActorState).toEqual({
      provider: 'dnd5e_srd_v1',
      configPath: expect.stringContaining('capabilities/advancement-derived-state.yaml'),
      config: {
        canonicalAdvancementPath: '/mechanics/advancement',
        lookupRoles: {
          classTrackSource: 'required',
          breakpointResolution: 'required',
          progressionScaling: 'required',
          grantedFeatureResolution: 'required'
        },
        compatibility: {
          derivedCacheLayout: 'dnd5e_srd_v1'
        }
      }
    });
  });
```

- [ ] **Step 2: Run the targeted contract tests and confirm failure**

Run:

```bash
./node_modules/.bin/vitest run \
  tests/capabilities/types.test.ts \
  tests/advancement-derived-state/config-loader.test.ts \
  tests/modules/module-loader.test.ts
```

Expected:

- `tests/capabilities/types.test.ts` FAIL because `capabilityDeclarationSchema` does not accept `advancementDerivedActorState`
- `tests/advancement-derived-state/config-loader.test.ts` FAIL because the loader file does not exist
- `tests/modules/module-loader.test.ts` FAIL because `LoadedSystemModule` has no `advancementDerivedActorState`

- [ ] **Step 3: Implement the capability config, config loader, and module-loading contract**

Update `src/capabilities/types.ts`:

```ts
const advancementDerivedActorStateCapabilitySchema = z
  .object({
    provider: definitionIdSchema,
    config: z.string().trim().min(1)
  })
  .strict();

export const capabilityDeclarationSchema = z
  .object({
    families: z.array(capabilityFamilyIdSchema).default([]),
    advancementDerivedActorState: advancementDerivedActorStateCapabilitySchema.optional()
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
        message: 'advancementDerivedActorState requires the advancement_derived_actor_state family'
      });
    }

    if (hasFamily && !input.advancementDerivedActorState) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['advancementDerivedActorState'],
        message: 'advancement_derived_actor_state requires advancementDerivedActorState config'
      });
    }
  });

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
    const seen = new Set<string>();

    document.outputs.forEach((output, index) => {
      if (output.kind === 'access_ref') {
        return;
      }

      if (seen.has(output.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['outputs', index, 'id'],
          message: `Duplicate derived output id: ${output.id}`
        });
        return;
      }

      seen.add(output.id);
    });
  });
```

Create `src/advancement-derived-state/types.ts`:

```ts
import { z } from 'zod';
import { safeJsonPointerPathSchema } from '../characters/json-pointer.js';
import type {
  AdvancementState,
  DerivedOutputDocument,
  PackScopedRef
} from '../capabilities/types.js';

export const lookupRoleRequirementSchema = z.enum(['required', 'optional']);

export const advancementDerivedActorStateConfigSchema = z
  .object({
    canonicalAdvancementPath: safeJsonPointerPathSchema,
    lookupRoles: z.record(z.string().min(1), lookupRoleRequirementSchema).default({}),
    compatibility: z
      .object({
        derivedCacheLayout: z.string().trim().min(1)
      })
      .strict()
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

export type AdvancementDerivedStateProvider = {
  id: string;
  version: string;
  compile(input: {
    characterId: string;
    sheetVersion: number;
    moduleSheet: Record<string, unknown>;
    config: AdvancementDerivedActorStateConfig;
    lookup: Record<string, unknown>;
  }): CompiledCharacterDerivedState;
};
```

Create `src/advancement-derived-state/config-loader.ts`:

```ts
import fs from 'node:fs';
import YAML from 'yaml';
import {
  advancementDerivedActorStateConfigSchema,
  type AdvancementDerivedActorStateConfig
} from './types.js';

export function loadAdvancementDerivedActorStateConfig(
  filePath: string
): AdvancementDerivedActorStateConfig {
  const parsed = YAML.parse(fs.readFileSync(filePath, 'utf8'));
  return advancementDerivedActorStateConfigSchema.parse(parsed);
}
```

Update `src/modules/types.ts`:

```ts
import type { AdvancementDerivedActorStateConfig } from '../advancement-derived-state/types.js';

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
  rules: ModuleRule[];
};
```

Update `src/modules/validation.ts` in the loaded-module path:

```ts
import { loadAdvancementDerivedActorStateConfig } from '../advancement-derived-state/config-loader.js';

  const advancementDerivedActorStateConfigPath = manifest.capabilities?.advancementDerivedActorState
    ? resolveReadableModulePath(
        identity,
        manifest.capabilities.advancementDerivedActorState.config,
        'file',
        'capabilities.advancementDerivedActorState.config',
        diagnostics
      )
    : null;

  const advancementDerivedActorState =
    advancementDerivedActorStateConfigPath && manifest.capabilities?.advancementDerivedActorState
      ? (() => {
          try {
            return {
              provider: manifest.capabilities.advancementDerivedActorState.provider,
              configPath: advancementDerivedActorStateConfigPath,
              config: loadAdvancementDerivedActorStateConfig(
                advancementDerivedActorStateConfigPath
              )
            };
          } catch (error) {
            addDiagnostic(diagnostics, {
              code: 'module_advancement_derived_actor_state_invalid',
              message:
                `Invalid advancement-derived-state config at ${advancementDerivedActorStateConfigPath}: ${toMessage(error)}`,
              rootDir,
              moduleId: manifest.id,
              moduleVersion: manifest.version,
              file: manifest.capabilities.advancementDerivedActorState.config
            });
            return null;
          }
        })()
      : undefined;
```

Also include `advancementDerivedActorState` in the returned loaded module object.

- [ ] **Step 4: Run the targeted tests and confirm they pass**

Run:

```bash
./node_modules/.bin/vitest run \
  tests/capabilities/types.test.ts \
  tests/advancement-derived-state/config-loader.test.ts \
  tests/modules/module-loader.test.ts
```

Expected:

- PASS for all three files

- [ ] **Step 5: Commit**

Run:

```bash
git add \
  src/capabilities/types.ts \
  src/advancement-derived-state/types.ts \
  src/advancement-derived-state/config-loader.ts \
  src/modules/types.ts \
  src/modules/validation.ts \
  tests/capabilities/types.test.ts \
  tests/advancement-derived-state/config-loader.test.ts \
  tests/modules/module-loader.test.ts
git commit -m "feat: add advancement derived state module contract"
```

## Task 2: Add Dedicated Derived-State Persistence

**Files:**
- Create: `src/db/migrations/0015_character_derived_state.sql`
- Create: `src/db/repositories/character-derived-state-repository.ts`
- Create: `tests/db/character-derived-state-repository.test.ts`

- [ ] **Step 1: Write the failing repository test**

Create `tests/db/character-derived-state-repository.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createCharacterDerivedStateRepository } from '../../src/db/repositories/character-derived-state-repository.js';

describe('character derived state repository', () => {
  it('stores one projection document per runtime character and cascades on delete', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const characters = createCharacterRepository(db);
    const derivedState = createCharacterDerivedStateRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });

    characters.upsert({
      id: 'pc_1',
      campaignId,
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {
        mechanics: {
          advancement: {
            tracks: []
          }
        }
      },
      derivedCache: {}
    });

    derivedState.upsert({
      characterId: 'pc_1',
      advancementState: {
        tracks: [
          {
            trackId: 'class_progression',
            rank: 1,
            selections: [{ kind: 'class', id: 'fighter' }],
            breakpointIds: []
          }
        ]
      },
      document: {
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 1,
        compiledAt: '2026-04-20T12:00:00.000Z',
        outputs: [{ kind: 'resource_ceiling', id: 'hit_dice', value: 1 }]
      }
    });

    expect(derivedState.get('pc_1')).toEqual({
      characterId: 'pc_1',
      advancementState: {
        tracks: [
          {
            trackId: 'class_progression',
            rank: 1,
            selections: [{ kind: 'class', id: 'fighter' }],
            breakpointIds: []
          }
        ]
      },
      document: {
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 1,
        compiledAt: '2026-04-20T12:00:00.000Z',
        outputs: [{ kind: 'resource_ceiling', id: 'hit_dice', value: 1 }]
      }
    });

    db.prepare('DELETE FROM runtime_characters WHERE id = ?').run('pc_1');

    expect(derivedState.get('pc_1')).toBeNull();
  });
});
```

- [ ] **Step 2: Run the repository test and confirm failure**

Run:

```bash
./node_modules/.bin/vitest run tests/db/character-derived-state-repository.test.ts
```

Expected:

- FAIL because the repository file and migration table do not exist yet

- [ ] **Step 3: Add the migration and repository**

Create `src/db/migrations/0015_character_derived_state.sql`:

```sql
CREATE TABLE IF NOT EXISTS character_derived_state_documents (
  character_id TEXT PRIMARY KEY REFERENCES runtime_characters(id) ON DELETE CASCADE,
  advancement_state_json TEXT NOT NULL,
  derived_output_document_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

Create `src/db/repositories/character-derived-state-repository.ts`:

```ts
import type { AdvancementState, DerivedOutputDocument } from '../../capabilities/types.js';
import type { GameDb } from '../database.js';

type CharacterDerivedStateRow = {
  characterId: string;
  advancementStateJson: string;
  derivedOutputDocumentJson: string;
};

export function createCharacterDerivedStateRepository(db: GameDb) {
  return {
    upsert(input: {
      characterId: string;
      advancementState: AdvancementState;
      document: DerivedOutputDocument;
    }) {
      db.prepare(
        `
          INSERT INTO character_derived_state_documents (
            character_id,
            advancement_state_json,
            derived_output_document_json
          ) VALUES (
            @characterId,
            @advancementStateJson,
            @derivedOutputDocumentJson
          )
          ON CONFLICT(character_id) DO UPDATE SET
            advancement_state_json = excluded.advancement_state_json,
            derived_output_document_json = excluded.derived_output_document_json,
            updated_at = CURRENT_TIMESTAMP
        `
      ).run({
        characterId: input.characterId,
        advancementStateJson: JSON.stringify(input.advancementState),
        derivedOutputDocumentJson: JSON.stringify(input.document)
      });
    },
    get(characterId: string) {
      const row = db
        .prepare(
          `
            SELECT
              character_id AS characterId,
              advancement_state_json AS advancementStateJson,
              derived_output_document_json AS derivedOutputDocumentJson
            FROM character_derived_state_documents
            WHERE character_id = ?
          `
        )
        .get(characterId) as CharacterDerivedStateRow | undefined;

      if (!row) {
        return null;
      }

      return {
        characterId: row.characterId,
        advancementState: JSON.parse(row.advancementStateJson) as AdvancementState,
        document: JSON.parse(row.derivedOutputDocumentJson) as DerivedOutputDocument
      };
    }
  };
}
```

- [ ] **Step 4: Run the repository test and confirm it passes**

Run:

```bash
./node_modules/.bin/vitest run tests/db/character-derived-state-repository.test.ts
```

Expected:

- PASS for the repository test

- [ ] **Step 5: Commit**

Run:

```bash
git add \
  src/db/migrations/0015_character_derived_state.sql \
  src/db/repositories/character-derived-state-repository.ts \
  tests/db/character-derived-state-repository.test.ts
git commit -m "feat: persist character derived state documents"
```

## Task 3: Build The Provider Registry, D&D Provider, And Compile Service

**Files:**
- Create: `src/advancement-derived-state/provider-registry.ts`
- Create: `src/advancement-derived-state/providers/dnd5e-srd-v1.ts`
- Create: `src/advancement-derived-state/service.ts`
- Create: `tests/advancement-derived-state/dnd5e-srd-v1.test.ts`
- Create: `tests/advancement-derived-state/service.test.ts`

- [ ] **Step 1: Write the failing provider and service tests**

Create `tests/advancement-derived-state/dnd5e-srd-v1.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { dnd5eSrdV1Provider } from '../../src/advancement-derived-state/providers/dnd5e-srd-v1.js';

describe('dnd5eSrdV1Provider', () => {
  it('compiles canonical advancement into typed outputs and a compatibility cache', () => {
    const compiled = dnd5eSrdV1Provider.compile({
      characterId: 'pc_1',
      sheetVersion: 3,
      moduleSheet: {
        mechanics: {
          advancement: {
            tracks: [
              {
                trackId: 'class_progression',
                rank: 3,
                selections: [{ kind: 'subclass_option', id: 'champion' }],
                breakpointIds: []
              }
            ]
          }
        }
      },
      config: {
        canonicalAdvancementPath: '/mechanics/advancement',
        lookupRoles: {
          classTrackSource: 'required',
          breakpointResolution: 'required',
          progressionScaling: 'required',
          grantedFeatureResolution: 'required'
        },
        compatibility: {
          derivedCacheLayout: 'dnd5e_srd_v1'
        }
      },
      lookup: {
        resolveTrackRef: () => ({ kind: 'class', id: 'fighter' }),
        resolveNumericScale: ({ scaleId, rank }) => {
          if (scaleId === 'proficiency_bonus' && rank === 3) {
            return 2;
          }

          return 0;
        },
        resolveGrantedAccess: () => [
          { kind: 'feature', id: 'fighting_style' },
          { kind: 'feature', id: 'second_wind' },
          { kind: 'feature', id: 'action_surge' },
          { kind: 'feature', id: 'improved_critical' }
        ]
      }
    });

    expect(compiled.advancementState).toEqual({
      tracks: [
        {
          trackId: 'class_progression',
          rank: 3,
          selections: [{ kind: 'subclass_option', id: 'champion' }],
          breakpointIds: []
        }
      ]
    });
    expect(compiled.document.outputs).toEqual(
      expect.arrayContaining([
        { kind: 'numeric_value', id: 'proficiency_bonus', value: 2 },
        { kind: 'resource_ceiling', id: 'hit_dice', value: 3 },
        {
          kind: 'access_ref',
          id: 'granted_feature',
          ref: { kind: 'feature', id: 'improved_critical' }
        }
      ])
    );
    expect(
      compiled.document.outputs.find(
        (output) => output.kind === 'access_ref' && output.id === 'prepared_spell'
      )
    ).toBeUndefined();
    expect(compiled.derivedCacheView).toMatchObject({
      progression: {
        totalLevel: 3,
        proficiencyBonus: 2
      },
      resources: {
        hitDiceMax: 3
      }
    });
  });
});
```

Create `tests/advancement-derived-state/service.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createAdvancementDerivedStateService } from '../../src/advancement-derived-state/service.js';

describe('createAdvancementDerivedStateService', () => {
  it('marks missing or mismatched persisted projections as stale and upserts compiled documents', () => {
    const repo = {
      get: vi.fn().mockReturnValue({
        characterId: 'pc_1',
        advancementState: { tracks: [] },
        document: {
          providerId: 'dnd5e_srd_v1',
          providerVersion: '0',
          sourceSheetVersion: 1,
          compiledAt: '2026-04-20T11:00:00.000Z',
          outputs: []
        }
      }),
      upsert: vi.fn()
    };

    const fakeProvider = {
      id: 'dnd5e_srd_v1',
      version: '1',
      compile: vi.fn().mockReturnValue({
        advancementState: { tracks: [] },
        providerAdvancementView: { tracks: [] },
        document: {
          providerId: 'dnd5e_srd_v1',
          providerVersion: '1',
          sourceSheetVersion: 2,
          compiledAt: '2026-04-20T12:00:00.000Z',
          outputs: [{ kind: 'numeric_value', id: 'proficiency_bonus', value: 2 }]
        },
        derivedCacheView: {
          progression: {
            proficiencyBonus: 2
          }
        }
      })
    };

    const service = createAdvancementDerivedStateService({
      system: {
        advancementDerivedActorState: {
          provider: 'dnd5e_srd_v1',
          configPath: '/tmp/advancement-derived-state.yaml',
          config: {
            canonicalAdvancementPath: '/mechanics/advancement',
            lookupRoles: {
              classTrackSource: 'required',
              breakpointResolution: 'required',
              progressionScaling: 'required',
              grantedFeatureResolution: 'required'
            },
            compatibility: {
              derivedCacheLayout: 'dnd5e_srd_v1'
            }
          }
        }
      },
      repo,
      providers: {
        dnd5e_srd_v1: fakeProvider
      },
      now: () => '2026-04-20T12:00:00.000Z'
    });

    const character = {
      id: 'pc_1',
      campaignId: 'cmp_1',
      systemModuleId: 'dnd5e-basic',
      systemModuleVersion: '1.0.0',
      kind: 'player',
      sheetVersion: 2,
      moduleSheet: {
        mechanics: {
          advancement: {
            tracks: []
          }
        }
      },
      derivedCache: {}
    };

    expect(service.needsRebuild({ character })).toBe(true);

    const compiled = service.compile({
      characterId: character.id,
      sheetVersion: character.sheetVersion,
      moduleSheet: character.moduleSheet,
      lookup: {
        resolveTrackRef: () => ({ kind: 'class', id: 'fighter' }),
        resolveNumericScale: () => 2,
        resolveGrantedAccess: () => []
      }
    });

    service.upsert({
      characterId: character.id,
      compiled: compiled!
    });

    expect(fakeProvider.compile).toHaveBeenCalledTimes(1);
    expect(repo.upsert).toHaveBeenCalledWith({
      characterId: 'pc_1',
      advancementState: { tracks: [] },
      document: {
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 2,
        compiledAt: '2026-04-20T12:00:00.000Z',
        outputs: [{ kind: 'numeric_value', id: 'proficiency_bonus', value: 2 }]
      }
    });
  });
});
```

- [ ] **Step 2: Run the targeted provider tests and confirm failure**

Run:

```bash
./node_modules/.bin/vitest run \
  tests/advancement-derived-state/dnd5e-srd-v1.test.ts \
  tests/advancement-derived-state/service.test.ts
```

Expected:

- FAIL because the provider, registry, and service files do not exist yet

- [ ] **Step 3: Implement the provider registry, D&D provider, and compile service**

Create `src/advancement-derived-state/provider-registry.ts`:

```ts
import { dnd5eSrdV1Provider } from './providers/dnd5e-srd-v1.js';
import type { AdvancementDerivedStateProvider } from './types.js';

const builtInProviders: Record<string, AdvancementDerivedStateProvider> = {
  [dnd5eSrdV1Provider.id]: dnd5eSrdV1Provider
};

export function resolveAdvancementDerivedStateProvider(
  id: string,
  overrides?: Record<string, AdvancementDerivedStateProvider>
) {
  const provider = overrides?.[id] ?? builtInProviders[id];

  if (!provider) {
    throw new Error(`Unknown advancement-derived-state provider: ${id}`);
  }

  return provider;
}
```

Create `src/advancement-derived-state/providers/dnd5e-srd-v1.ts`:

```ts
import { getPointer } from '../../characters/json-pointer.js';
import { advancementStateSchema, type PackScopedRef } from '../../capabilities/types.js';
import type {
  AdvancementDerivedActorStateConfig,
  CompiledCharacterDerivedState,
  ProviderAdvancementView
} from '../types.js';

type Dnd5eSrdLookup = {
  resolveTrackRef(track: {
    trackId: string;
    rank?: number;
    selections: PackScopedRef[];
    breakpointIds: string[];
  }): PackScopedRef;
  resolveNumericScale(input: { scaleId: string; rank: number }): number;
  resolveGrantedAccess(input: {
    advancementState: ReturnType<typeof advancementStateSchema.parse>;
    providerAdvancementView: ProviderAdvancementView;
  }): PackScopedRef[];
};

export const dnd5eSrdV1Provider = {
  id: 'dnd5e_srd_v1',
  version: '1',
  compile(input: {
    characterId: string;
    sheetVersion: number;
    moduleSheet: Record<string, unknown>;
    config: AdvancementDerivedActorStateConfig;
    lookup: Dnd5eSrdLookup;
  }): CompiledCharacterDerivedState {
    const canonical = getPointer(
      input.moduleSheet,
      input.config.canonicalAdvancementPath
    );
    const advancementState = advancementStateSchema.parse(canonical);
    const providerAdvancementView = {
      tracks: advancementState.tracks.map((track) => ({
        ...track,
        trackRef: input.lookup.resolveTrackRef(track)
      }))
    };
    const totalLevel = advancementState.tracks.reduce(
      (sum, track) => sum + (track.rank ?? 0),
      0
    );
    const proficiencyBonus = input.lookup.resolveNumericScale({
      scaleId: 'proficiency_bonus',
      rank: totalLevel
    });
    const grantedAccess = input.lookup.resolveGrantedAccess({
      advancementState,
      providerAdvancementView
    });

    return {
      advancementState,
      providerAdvancementView,
      document: {
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: input.sheetVersion,
        compiledAt: '1970-01-01T00:00:00.000Z',
        outputs: [
          { kind: 'numeric_value', id: 'proficiency_bonus', value: proficiencyBonus },
          { kind: 'resource_ceiling', id: 'hit_dice', value: totalLevel },
          ...grantedAccess.map((ref) => ({
            kind: 'access_ref' as const,
            id: 'granted_feature',
            ref
          }))
        ]
      },
      derivedCacheView: {
        progression: {
          totalLevel,
          proficiencyBonus
        },
        resources: {
          hitDiceMax: totalLevel
        },
        access: {
          grantedFeatures: grantedAccess.map((ref) => ({
            kind: ref.kind,
            id: ref.id
          }))
        }
      }
    };
  }
};
```

Create `src/advancement-derived-state/service.ts`:

```ts
import type { RuntimeCharacter } from '../characters/types.js';
import type {
  AdvancementDerivedActorStateConfig,
  AdvancementDerivedStateProvider,
  CompiledCharacterDerivedState
} from './types.js';
import { resolveAdvancementDerivedStateProvider } from './provider-registry.js';

export function createAdvancementDerivedStateService(input: {
  system: {
    advancementDerivedActorState?: {
      provider: string;
      configPath: string;
      config: AdvancementDerivedActorStateConfig;
    };
  };
  repo: {
    get(characterId: string): {
      characterId: string;
      advancementState: CompiledCharacterDerivedState['advancementState'];
      document: CompiledCharacterDerivedState['document'];
    } | null;
    upsert(input: {
      characterId: string;
      advancementState: CompiledCharacterDerivedState['advancementState'];
      document: CompiledCharacterDerivedState['document'];
    }): void;
  };
  providers?: Record<string, AdvancementDerivedStateProvider>;
  now?: () => string;
}) {
  const contract = input.system.advancementDerivedActorState;
  const provider = contract
    ? resolveAdvancementDerivedStateProvider(contract.provider, input.providers)
    : null;

  return {
    isEnabled() {
      return !!contract && !!provider;
    },
    get(characterId: string) {
      return input.repo.get(characterId);
    },
    needsRebuild(inputValue: { character: RuntimeCharacter }) {
      if (!contract || !provider) {
        return false;
      }

      const persisted = input.repo.get(inputValue.character.id);

      if (!persisted) {
        return true;
      }

      return (
        persisted.document.providerId !== provider.id ||
        persisted.document.providerVersion !== provider.version ||
        persisted.document.sourceSheetVersion !== inputValue.character.sheetVersion
      );
    },
    compile(inputValue: {
      characterId: string;
      sheetVersion: number;
      moduleSheet: Record<string, unknown>;
      lookup: Record<string, unknown>;
    }) {
      if (!contract || !provider) {
        return null;
      }

      const compiled = provider.compile({
        characterId: inputValue.characterId,
        sheetVersion: inputValue.sheetVersion,
        moduleSheet: inputValue.moduleSheet,
        config: contract.config,
        lookup: inputValue.lookup
      });

      return {
        ...compiled,
        document: {
          ...compiled.document,
          providerId: provider.id,
          providerVersion: provider.version,
          sourceSheetVersion: inputValue.sheetVersion,
          compiledAt: input.now?.() ?? new Date().toISOString()
        }
      };
    },
    upsert(inputValue: {
      characterId: string;
      compiled: CompiledCharacterDerivedState;
    }) {
      input.repo.upsert({
        characterId: inputValue.characterId,
        advancementState: inputValue.compiled.advancementState,
        document: inputValue.compiled.document
      });
    }
  };
}
```

- [ ] **Step 4: Run the provider tests and confirm they pass**

Run:

```bash
./node_modules/.bin/vitest run \
  tests/advancement-derived-state/dnd5e-srd-v1.test.ts \
  tests/advancement-derived-state/service.test.ts
```

Expected:

- PASS for both provider/service test files

- [ ] **Step 5: Commit**

Run:

```bash
git add \
  src/advancement-derived-state/provider-registry.ts \
  src/advancement-derived-state/providers/dnd5e-srd-v1.ts \
  src/advancement-derived-state/service.ts \
  tests/advancement-derived-state/dnd5e-srd-v1.test.ts \
  tests/advancement-derived-state/service.test.ts
git commit -m "feat: add advancement derived state provider service"
```

## Task 4: Integrate Derived-State Compilation Into Character Writes

**Files:**
- Create: `src/characters/summary.ts`
- Modify: `src/characters/service.ts:1-282`
- Modify: `tests/characters/service.test.ts`

- [ ] **Step 1: Write the failing character-service test**

Add this test to `tests/characters/service.test.ts`:

```ts
  it('rebuilds provider-owned derived state on import and reload instead of preserving arbitrary cache fields', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'codex-dm-characters-'));
    const db = createDatabase(path.join(dataDir, 'game.sqlite'));
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const repo = createCharacterRepository(db);
    const resourceRepo = createCharacterResourceRepository(db);
    const effectRepo = createCharacterEffectRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );

    const compiledStates = [
      {
        advancementState: { tracks: [] },
        providerAdvancementView: { tracks: [] },
        document: {
          providerId: 'dnd5e_srd_v1',
          providerVersion: '1',
          sourceSheetVersion: 1,
          compiledAt: '2026-04-20T12:00:00.000Z',
          outputs: [{ kind: 'resource_ceiling', id: 'hit_dice', value: 1 }]
        },
        derivedCacheView: {
          resources: { hitDiceMax: 1 },
          checks: { stealth: { total: 4 } }
        }
      },
      {
        advancementState: { tracks: [] },
        providerAdvancementView: { tracks: [] },
        document: {
          providerId: 'dnd5e_srd_v1',
          providerVersion: '1',
          sourceSheetVersion: 2,
          compiledAt: '2026-04-20T12:05:00.000Z',
          outputs: [{ kind: 'resource_ceiling', id: 'hit_dice', value: 2 }]
        },
        derivedCacheView: {
          resources: { hitDiceMax: 2 },
          checks: { stealth: { total: 5 } }
        }
      }
    ];

    const advancementDerivedStateService = {
      compile: vi.fn().mockImplementation(() => compiledStates.shift() ?? null),
      upsert: vi.fn()
    };

    const service = createCharacterService({
      dataDir,
      repo,
      transaction: createTransactionRunner(db),
      projectionService: createCharacterStateProjectionService({
        resourceRepo,
        effectRepo,
        resources: system.resources,
        effects: system.effects
      }),
      advancementDerivedStateService,
      system
    });

    const imported = service.importLibraryCharacter({
      campaignId,
      templateId: 'apprentice-scout'
    });

    const importedRecord = repo.get(imported.characterId)!;

    expect(importedRecord.derivedCache).toEqual(
      expect.objectContaining({
        displayName: 'Tamsin Vale',
        summary: ['Scout', 'Border watch apprentice'],
        resources: { hitDiceMax: 1 },
        checks: { stealth: { total: 4 } }
      })
    );

    repo.upsert({
      ...importedRecord,
      derivedCache: {
        ...importedRecord.derivedCache,
        staleFlag: true
      }
    });

    const exported = service.exportCharacter({
      campaignId,
      characterId: imported.characterId
    });

    writeFileSync(
      exported.filePath,
      [
        'identity:',
        '  name: Tamsin Vale',
        '  archetype: Scout',
        'narrative:',
        '  origin: River watch',
        'mechanics:',
        '  core:',
        '    focus: awareness'
      ].join('\\n'),
      'utf8'
    );

    service.reloadCharacter({
      campaignId,
      characterId: imported.characterId
    });

    expect(repo.get(imported.characterId)?.derivedCache).toEqual(
      expect.objectContaining({
        displayName: 'Tamsin Vale',
        summary: ['Scout', 'River watch'],
        resources: { hitDiceMax: 2 },
        checks: { stealth: { total: 5 } }
      })
    );
    expect(repo.get(imported.characterId)?.derivedCache).not.toHaveProperty('staleFlag');
    expect(advancementDerivedStateService.compile).toHaveBeenCalledTimes(2);
    expect(advancementDerivedStateService.upsert).toHaveBeenCalledTimes(2);
  });
```

- [ ] **Step 2: Run the character-service test and confirm failure**

Run:

```bash
./node_modules/.bin/vitest run tests/characters/service.test.ts
```

Expected:

- FAIL because `createCharacterService` does not accept `advancementDerivedStateService`
- FAIL because reload still preserves arbitrary existing `derivedCache` fields

- [ ] **Step 3: Extract summary helpers and integrate compile/upsert on create/import/reload**

Create `src/characters/summary.ts`:

```ts
import type { CharacterSummary } from '../core/types.js';
import { getPointer } from './json-pointer.js';

export function summarizeModuleSheet(
  character: {
    id: string;
    kind: string;
    sourceLibraryId?: string;
    moduleSheet: Record<string, unknown>;
  },
  mappings: {
    displayName: string;
    summary: string[];
  }
): CharacterSummary {
  const displayNameValue = getPointer(character.moduleSheet, mappings.displayName);
  const summary = mappings.summary
    .map((pointer) => getPointer(character.moduleSheet, pointer))
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0);

  return {
    id: character.id,
    kind: character.kind,
    displayName:
      typeof displayNameValue === 'string' && displayNameValue.trim().length > 0
        ? displayNameValue
        : character.id,
    summary,
    ...(character.sourceLibraryId ? { sourceLibraryId: character.sourceLibraryId } : {})
  };
}

export function mergeCharacterSummaryIntoDerivedCache(input: {
  derivedCache: Record<string, unknown>;
  summary: CharacterSummary;
}) {
  return {
    ...input.derivedCache,
    displayName: input.summary.displayName,
    summary: input.summary.summary
  };
}
```

Update `src/characters/service.ts`:

```ts
import {
  mergeCharacterSummaryIntoDerivedCache,
  summarizeModuleSheet
} from './summary.js';

type CharacterServiceOptions = {
  dataDir: string;
  repo: CharacterRepositoryLike;
  transaction: <T>(work: () => T) => T;
  projectionService: CharacterStateProjectionService;
  advancementDerivedStateService?: {
    compile(input: {
      characterId: string;
      sheetVersion: number;
      moduleSheet: Record<string, unknown>;
      lookup: Record<string, unknown>;
    }): {
      advancementState: Record<string, unknown>;
      providerAdvancementView: Record<string, unknown>;
      document: Record<string, unknown>;
      derivedCacheView: Record<string, unknown>;
    } | null;
    upsert(input: {
      characterId: string;
      compiled: {
        advancementState: Record<string, unknown>;
        providerAdvancementView: Record<string, unknown>;
        document: Record<string, unknown>;
        derivedCacheView: Record<string, unknown>;
      };
    }): void;
  };
  system: {
    id: string;
    version: string;
    character: {
      schemaPath: string;
      mappings: {
        displayName: string;
        summary: string[];
      };
    };
    templates?: {
      charactersRoot: string;
    };
  };
};

function compileDerivedStateIfEnabled(input: {
  characterId: string;
  sheetVersion: number;
  moduleSheet: Record<string, unknown>;
  options: CharacterServiceOptions;
}) {
  return input.options.advancementDerivedStateService?.compile({
    characterId: input.characterId,
    sheetVersion: input.sheetVersion,
    moduleSheet: input.moduleSheet,
    lookup: {}
  });
}
```

Then replace the create/import/reload write path with this pattern:

```ts
      const compiled = compileDerivedStateIfEnabled({
        characterId: id,
        sheetVersion: 1,
        moduleSheet,
        options
      });
      const summary = summarizeModuleSheet(
        {
          id,
          kind: 'player',
          moduleSheet
        },
        options.system.character.mappings
      );

      const record = {
        id,
        campaignId: input.campaignId,
        systemModuleId: options.system.id,
        systemModuleVersion: options.system.version,
        kind: 'player',
        sheetVersion: 1,
        moduleSheet,
        derivedCache: mergeCharacterSummaryIntoDerivedCache({
          derivedCache: compiled?.derivedCacheView ?? {},
          summary
        })
      };

      const reconciliation = options.transaction(() => {
        options.repo.upsert(record);

        if (compiled) {
          options.advancementDerivedStateService?.upsert({
            characterId: record.id,
            compiled
          });
        }

        return options.projectionService.reconcileCharacterState({
          character: record,
          trigger: 'created'
        });
      });
```

Use the same pattern in `importLibraryCharacter()` and `reloadCharacter()`, but on reload:

```ts
      const compiled = compileDerivedStateIfEnabled({
        characterId: character.id,
        sheetVersion: character.sheetVersion + 1,
        moduleSheet,
        options
      });

      const nextRecord = {
        ...character,
        sheetVersion: character.sheetVersion + 1,
        moduleSheet,
        derivedCache: mergeCharacterSummaryIntoDerivedCache({
          derivedCache: compiled?.derivedCacheView ?? {},
          summary
        })
      };
```

That explicit replacement is the behavior change the spec requires.

- [ ] **Step 4: Run the character-service test and confirm it passes**

Run:

```bash
./node_modules/.bin/vitest run tests/characters/service.test.ts
```

Expected:

- PASS for the new derived-state integration test
- PASS for the existing import/export/reload tests after updating any assertions that depended on arbitrary cache preservation

- [ ] **Step 5: Commit**

Run:

```bash
git add \
  src/characters/summary.ts \
  src/characters/service.ts \
  tests/characters/service.test.ts
git commit -m "feat: rebuild derived state during character writes"
```

## Task 5: Add Startup Repair And Final Verification

**Files:**
- Create: `src/advancement-derived-state/runtime-repair.ts`
- Modify: `src/app/bootstrap.ts:398-432,645-667`
- Modify: `src/engine/persistent-tool-registry.ts:174-200,326-352`
- Create: `tests/advancement-derived-state/runtime-repair.test.ts`

- [ ] **Step 1: Write the failing startup-repair test**

Create `tests/advancement-derived-state/runtime-repair.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { rebuildCharacterDerivedStateIfStale } from '../../src/advancement-derived-state/runtime-repair.js';

describe('rebuildCharacterDerivedStateIfStale', () => {
  it('rebuilds stale provider projections, replaces compatibility cache, and preserves summary fields', () => {
    const characterRepo = {
      upsert: vi.fn()
    };
    const service = {
      needsRebuild: vi.fn().mockReturnValue(true),
      compile: vi.fn().mockReturnValue({
        advancementState: { tracks: [] },
        providerAdvancementView: { tracks: [] },
        document: {
          providerId: 'dnd5e_srd_v1',
          providerVersion: '1',
          sourceSheetVersion: 2,
          compiledAt: '2026-04-20T12:10:00.000Z',
          outputs: [{ kind: 'numeric_value', id: 'proficiency_bonus', value: 2 }]
        },
        derivedCacheView: {
          progression: {
            proficiencyBonus: 2
          }
        }
      }),
      upsert: vi.fn()
    };

    const character = {
      id: 'pc_1',
      campaignId: 'cmp_1',
      systemModuleId: 'dnd5e-basic',
      systemModuleVersion: '1.0.0',
      kind: 'player',
      sheetVersion: 2,
      moduleSheet: {
        identity: { name: 'Nim', archetype: 'Scout' },
        narrative: { origin: 'Road warden camp' },
        mechanics: {
          advancement: {
            tracks: []
          }
        }
      },
      derivedCache: {
        staleFlag: true
      }
    };

    const result = rebuildCharacterDerivedStateIfStale({
      character,
      advancementDerivedStateService: service,
      characterRepo,
      mappings: {
        displayName: '/identity/name',
        summary: ['/identity/archetype', '/narrative/origin']
      }
    });

    expect(result.rebuilt).toBe(true);
    expect(result.character.derivedCache).toEqual({
      progression: {
        proficiencyBonus: 2
      },
      displayName: 'Nim',
      summary: ['Scout', 'Road warden camp']
    });
    expect(characterRepo.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'pc_1',
        derivedCache: {
          progression: {
            proficiencyBonus: 2
          },
          displayName: 'Nim',
          summary: ['Scout', 'Road warden camp']
        }
      })
    );
    expect(service.upsert).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run the startup-repair test and confirm failure**

Run:

```bash
./node_modules/.bin/vitest run tests/advancement-derived-state/runtime-repair.test.ts
```

Expected:

- FAIL because the runtime-repair helper does not exist yet

- [ ] **Step 3: Implement startup repair and wire it into bootstrap and the persistent registry**

Create `src/advancement-derived-state/runtime-repair.ts`:

```ts
import {
  mergeCharacterSummaryIntoDerivedCache,
  summarizeModuleSheet
} from '../characters/summary.js';
import type { RuntimeCharacter } from '../characters/types.js';

export function rebuildCharacterDerivedStateIfStale(input: {
  character: RuntimeCharacter;
  advancementDerivedStateService?: {
    needsRebuild(input: { character: RuntimeCharacter }): boolean;
    compile(input: {
      characterId: string;
      sheetVersion: number;
      moduleSheet: Record<string, unknown>;
      lookup: Record<string, unknown>;
    }): {
      advancementState: Record<string, unknown>;
      providerAdvancementView: Record<string, unknown>;
      document: Record<string, unknown>;
      derivedCacheView: Record<string, unknown>;
    } | null;
    upsert(input: {
      characterId: string;
      compiled: {
        advancementState: Record<string, unknown>;
        providerAdvancementView: Record<string, unknown>;
        document: Record<string, unknown>;
        derivedCacheView: Record<string, unknown>;
      };
    }): void;
  };
  characterRepo: {
    upsert(input: RuntimeCharacter): void;
  };
  mappings: {
    displayName: string;
    summary: string[];
  };
}) {
  if (!input.advancementDerivedStateService?.needsRebuild({ character: input.character })) {
    return {
      rebuilt: false,
      character: input.character
    };
  }

  const compiled = input.advancementDerivedStateService.compile({
    characterId: input.character.id,
    sheetVersion: input.character.sheetVersion,
    moduleSheet: input.character.moduleSheet,
    lookup: {}
  });

  if (!compiled) {
    return {
      rebuilt: false,
      character: input.character
    };
  }

  const summary = summarizeModuleSheet(input.character, input.mappings);
  const nextCharacter = {
    ...input.character,
    derivedCache: mergeCharacterSummaryIntoDerivedCache({
      derivedCache: compiled.derivedCacheView,
      summary
    })
  };

  input.characterRepo.upsert(nextCharacter);
  input.advancementDerivedStateService.upsert({
    characterId: input.character.id,
    compiled
  });

  return {
    rebuilt: true,
    character: nextCharacter
  };
}
```

Update `src/app/bootstrap.ts` near service creation:

```ts
  const characterDerivedState = createCharacterDerivedStateRepository(db);
  const advancementDerivedStateService = createAdvancementDerivedStateService({
    system,
    repo: characterDerivedState
  });

  const characterService = createCharacterService({
    dataDir,
    repo: characters,
    transaction,
    projectionService,
    advancementDerivedStateService,
    system
  });
```

Then update the startup loop:

```ts
      const repaired = rebuildCharacterDerivedStateIfStale({
        character,
        advancementDerivedStateService,
        characterRepo: characters,
        mappings: system.character.mappings
      });

      const reconciliation = projectionService.reconcileCharacterState({
        character: repaired.character,
        trigger: 'startup'
      });
```

Make the same service creation and startup-loop change in `src/engine/persistent-tool-registry.ts`.

- [ ] **Step 4: Run the targeted tests, then run full verification**

Run the focused tests first:

```bash
./node_modules/.bin/vitest run \
  tests/advancement-derived-state/runtime-repair.test.ts \
  tests/characters/service.test.ts \
  tests/capabilities/types.test.ts \
  tests/modules/module-loader.test.ts \
  tests/db/character-derived-state-repository.test.ts \
  tests/advancement-derived-state/dnd5e-srd-v1.test.ts \
  tests/advancement-derived-state/service.test.ts
```

Expected:

- PASS for all focused derived-state tests

Then run repo-required verification:

```bash
npm run check
npm test
```

Expected:

- `npm run check` exits `0`
- `npm test` exits `0`

- [ ] **Step 5: Commit**

Run:

```bash
git add \
  src/advancement-derived-state/runtime-repair.ts \
  src/app/bootstrap.ts \
  src/engine/persistent-tool-registry.ts \
  tests/advancement-derived-state/runtime-repair.test.ts
git commit -m "feat: repair stale derived state on startup"
```

## Self-Review

### Spec Coverage

- Canonical advancement stays in `moduleSheet`: covered in Tasks 3 and 4.
- `derivedCache` becomes compatibility-only and is replaced wholesale on rebuild: covered in Tasks 3, 4, and 5.
- Dedicated typed projection persistence: covered in Task 2.
- Platform-invoked D&D-targeted provider: covered in Task 3.
- Manifest/config surface with lookup roles rather than hardcoded kind ids: covered in Task 1.
- No conflicting redefinition of merged `AdvancementState`: Task 1 and Task 3 use `ProviderAdvancementView` as the richer provider-only shape.
- `access_ref` narrowed to granted/legal access only: covered in Task 1 tests and Task 3 provider tests.
- Startup repair lifecycle: covered in Task 5.

### Placeholder Scan

No `TODO`, `TBD`, or “similar to” shortcuts remain.

### Type Consistency

- `AdvancementState` remains the merged foundation contract.
- `ProviderAdvancementView` is the richer provider-only shape.
- `DerivedOutputDocument` consistently carries metadata.
- Character write/startup integration consistently uses `mergeCharacterSummaryIntoDerivedCache()` to avoid drift between code paths.
