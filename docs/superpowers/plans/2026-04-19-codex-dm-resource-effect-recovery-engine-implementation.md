# Resource, Effect, And Recovery Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Epic 4 by moving live resource and effect state into first-class runtime tables, adding deterministic projection and mutation services, and wiring generic expiry and recovery flows through the existing runtime and MCP tool path.

**Architecture:** Keep `runtime_characters.module_sheet_json` authoritative for static build and configuration data only. Load module-owned resource, effect, and recovery definitions from the existing `schema/resources.yaml` and `schema/effects.yaml` paths; then persist live state in dedicated SQLite tables and expose all mutations through deterministic services and MCP tools. Epic 4 owns storage, projection, exclusivity, expiry, and recovery validation/application, while Epic 5 later supplies authoritative progression context without reopening these contracts.

**Tech Stack:** TypeScript, Node.js 22, SQLite via `better-sqlite3`, `yaml`, `zod`, `vitest`, existing event-log/audit plumbing, existing bootstrap and MCP registry flow

---

## Scope Check

This plan stays inside the approved Epic 4 boundary:

- first-class runtime resource state
- first-class runtime effect state
- module-owned resource, effect, and recovery definitions
- projection and reconciliation from static character data into live runtime rows
- deterministic spend, restore, set, apply, remove, expire, and recover services
- generic duration and exclusive-slot handling
- event-log durability and visibility for state mutations
- runtime and MCP integration

This plan intentionally stops before:

- initiative, turn order, and combat state
- authoritative world time or travel clocks
- D&D-specific mechanics in core types
- a generic action DSL
- module authoring ergonomics beyond the minimum runtime contract

These slices are tightly sequential and share the same persistence and tool boundaries, so they should remain one implementation plan rather than being split into independent specs.

## File Map

### Module definitions and example data

- Create: `src/character-state/types.ts`
- Create: `src/character-state/definition-loader.ts`
- Modify: `src/modules/types.ts`
- Modify: `src/modules/module-loader.ts`
- Modify: `systems/example-fantasy/0.2.0/module.yaml`
- Modify: `systems/example-fantasy/0.2.0/schema/resources.yaml`
- Modify: `systems/example-fantasy/0.2.0/schema/effects.yaml`
- Modify: `systems/example-fantasy/0.2.0/schema/character.yaml`
- Modify: `characters/library/example-fantasy/apprentice-scout.yaml`
- Modify: `src/characters/creation-service.ts`

### Persistence

- Create: `src/db/migrations/0008_resource_effect_runtime.sql`
- Create: `src/db/repositories/character-resource-repository.ts`
- Create: `src/db/repositories/character-effect-repository.ts`

### Runtime services

- Create: `src/character-state/projection-service.ts`
- Create: `src/character-state/resource-state-service.ts`
- Create: `src/character-state/effect-state-service.ts`
- Create: `src/character-state/recovery-service.ts`
- Modify: `src/characters/service.ts`

### Runtime and MCP integration

- Modify: `src/engine/tool-registry.ts`
- Modify: `src/engine/persistent-tool-registry.ts`
- Modify: `src/app/bootstrap.ts`
- Modify: `src/mcp/server.ts`

### Tests

- Create: `tests/character-state/definition-loader.test.ts`
- Create: `tests/db/character-state-repositories.test.ts`
- Create: `tests/character-state/projection-service.test.ts`
- Create: `tests/character-state/resource-state-service.test.ts`
- Create: `tests/character-state/effect-state-service.test.ts`
- Create: `tests/character-state/recovery-service.test.ts`
- Modify: `tests/modules/module-loader.test.ts`
- Modify: `tests/characters/creation-service.test.ts`
- Modify: `tests/characters/schema-validator.test.ts`
- Modify: `tests/characters/service.test.ts`
- Modify: `tests/engine/tool-registry.test.ts`
- Modify: `tests/mcp/server.test.ts`
- Modify: `tests/app/live-session.test.ts`
- Modify: `tests/db/game-db.test.ts`

### Docs

- Modify: `docs/current-state.md`
- Modify: `docs/platform-readiness-epics.md`

## Task 1: Load Resource, Effect, And Recovery Definitions And Move Example Live State Out Of `moduleSheet`

**Files:**
- Create: `src/character-state/types.ts`
- Create: `src/character-state/definition-loader.ts`
- Modify: `src/modules/types.ts`
- Modify: `src/modules/module-loader.ts`
- Modify: `systems/example-fantasy/0.2.0/module.yaml`
- Modify: `systems/example-fantasy/0.2.0/schema/resources.yaml`
- Modify: `systems/example-fantasy/0.2.0/schema/effects.yaml`
- Modify: `systems/example-fantasy/0.2.0/schema/character.yaml`
- Modify: `characters/library/example-fantasy/apprentice-scout.yaml`
- Modify: `src/characters/creation-service.ts`
- Modify: `tests/modules/module-loader.test.ts`
- Create: `tests/character-state/definition-loader.test.ts`
- Modify: `tests/characters/creation-service.test.ts`
- Modify: `tests/characters/schema-validator.test.ts`

- [ ] **Step 1: Write the failing tests for loaded definitions and the example-sheet split**

Create `tests/character-state/definition-loader.test.ts`:

```ts
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadCharacterStateDefinitions } from '../../src/character-state/definition-loader.js';

describe('loadCharacterStateDefinitions', () => {
  it('parses resources, recoveries, and effects from YAML documents', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'character-state-defs-'));
    const resourcesPath = path.join(root, 'resources.yaml');
    const effectsPath = path.join(root, 'effects.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      resourcesPath,
      [
        'resources:',
        '  - id: stamina',
        '    visibility: public',
        '    initialValue:',
        '      kind: fixed',
        '      value: 6',
        '    maxValue:',
        '      kind: fixed',
        '      value: 6',
        'recoveries:',
        '  - id: breather',
        '    requirements:',
        '      minimumElapsed:',
        '        unit: minute',
        '        amount: 10',
        '      interruptionsInvalidate: true',
        '    resourceChanges:',
        '      - resourceId: stamina',
        '        mode: restore_to_max'
      ].join('\\n'),
      'utf8'
    );
    writeFileSync(
      effectsPath,
      [
        'effects:',
        '  - id: watchful_focus',
        '    visibility: public',
        '    exclusiveSlotKey: focus',
        '    exclusiveBehavior: supersede',
        '    duration:',
        '      kind: step_count',
        '      counter: round',
        '      amount: 10'
      ].join('\\n'),
      'utf8'
    );

    expect(loadCharacterStateDefinitions({ resourcesPath, effectsPath })).toEqual({
      resources: expect.objectContaining({
        resources: [
          expect.objectContaining({ id: 'stamina', visibility: 'public' })
        ],
        recoveries: [
          expect.objectContaining({ id: 'breather' })
        ]
      }),
      effects: expect.objectContaining({
        effects: [
          expect.objectContaining({
            id: 'watchful_focus',
            exclusiveSlotKey: 'focus',
            exclusiveBehavior: 'supersede'
          })
        ]
      })
    });
  });
});
```

Update `tests/modules/module-loader.test.ts` with:

```ts
  it('loads resource, effect, and recovery definitions from the module', () => {
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );

    expect(system.resources.resources).toEqual([
      expect.objectContaining({ id: 'stamina', visibility: 'public' })
    ]);
    expect(system.resources.recoveries).toEqual([
      expect.objectContaining({ id: 'breather' })
    ]);
    expect(system.effects.effects).toEqual([
      expect.objectContaining({
        id: 'watchful_focus',
        exclusiveSlotKey: 'focus'
      })
    ]);
  });
```

Update `tests/characters/creation-service.test.ts` expected draft and completed sheet to remove the `resources` block entirely, for example:

```ts
    expect(draft).toEqual({
      draftId: expect.any(String),
      sheet: {
        identity: {
          name: 'Unnamed',
          archetype: ''
        },
        narrative: {
          origin: ''
        },
        mechanics: {
          core: {}
        }
      },
      currentStepId: 'archetype',
      completedStepIds: [],
      nextPrompt: 'What kind of wanderer are you?'
    });
```

Update `tests/characters/schema-validator.test.ts`:

```ts
  it('accepts the example-fantasy module sheet without runtime resources', () => {
    expect(
      validator.validate({
        identity: { name: 'Nim', archetype: 'Scout' },
        narrative: { origin: 'Road warden camp' },
        mechanics: { core: { focus: 'awareness' } }
      })
    ).toEqual({
      identity: { name: 'Nim', archetype: 'Scout' },
      narrative: { origin: 'Road warden camp' },
      mechanics: { core: { focus: 'awareness' } }
    });
  });
```

- [ ] **Step 2: Run the targeted tests to verify they fail**

Run:

```bash
npm test -- tests/character-state/definition-loader.test.ts tests/modules/module-loader.test.ts tests/characters/creation-service.test.ts tests/characters/schema-validator.test.ts
```

Expected:

- `tests/character-state/definition-loader.test.ts` FAIL because `src/character-state/definition-loader.ts` does not exist
- `tests/modules/module-loader.test.ts` FAIL because `system.resources` and `system.effects` are not loaded
- character tests FAIL because the example module still requires `resources` in the static sheet

- [ ] **Step 3: Implement the definition loader and update the example module**

Create `src/character-state/types.ts`:

```ts
import { z } from 'zod';
import { visibilitySchema } from '../audit/types.js';

const fixedNumericSourceSchema = z.object({
  kind: z.literal('fixed'),
  value: z.number().int().min(0)
}).strict();

const pointerNumericSourceSchema = z.object({
  kind: z.literal('character_pointer'),
  source: z.enum(['module_sheet', 'derived_cache']),
  path: z.string().min(1),
  default: z.number().int().min(0).optional()
}).strict();

export const resourceNumericSourceSchema = z.union([
  fixedNumericSourceSchema,
  pointerNumericSourceSchema
]);

export const resourceDefinitionSchema = z.object({
  id: z.string().min(1),
  visibility: visibilitySchema.default('public'),
  initialValue: resourceNumericSourceSchema,
  maxValue: resourceNumericSourceSchema
}).strict();

export const recoveryDefinitionSchema = z.object({
  id: z.string().min(1),
  requirements: z.object({
    minimumElapsed: z.object({
      unit: z.string().min(1),
      amount: z.number().int().min(1)
    }).strict(),
    interruptionsInvalidate: z.boolean().default(false)
  }).strict(),
  resourceChanges: z.array(
    z.object({
      resourceId: z.string().min(1),
      mode: z.enum(['restore_to_max', 'restore_by_amount', 'set_to_value']),
      amount: z.number().int().min(0).optional(),
      value: z.number().int().min(0).optional()
    }).strict()
  ).default([]),
  effectChanges: z.array(
    z.object({
      effectId: z.string().min(1),
      mode: z.enum(['remove_active'])
    }).strict()
  ).default([])
}).strict();

export const resourcesDocumentSchema = z.object({
  resources: z.array(resourceDefinitionSchema).min(1),
  recoveries: z.array(recoveryDefinitionSchema).default([])
}).strict();

export const durationDefinitionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('indefinite') }).strict(),
  z.object({
    kind: z.literal('elapsed_time'),
    unit: z.string().min(1),
    amount: z.number().int().min(1)
  }).strict(),
  z.object({
    kind: z.literal('step_count'),
    counter: z.string().min(1),
    amount: z.number().int().min(1)
  }).strict(),
  z.object({
    kind: z.literal('until_recovery'),
    recoveryId: z.string().min(1)
  }).strict()
]);

export const effectDefinitionSchema = z.object({
  id: z.string().min(1),
  visibility: visibilitySchema.default('public'),
  exclusiveSlotKey: z.string().min(1).optional(),
  exclusiveBehavior: z.enum(['supersede', 'reject']).default('reject'),
  duration: durationDefinitionSchema.default({ kind: 'indefinite' })
}).strict();

export const effectsDocumentSchema = z.object({
  effects: z.array(effectDefinitionSchema).min(1)
}).strict();

export type ResourceDefinition = z.infer<typeof resourceDefinitionSchema>;
export type RecoveryDefinition = z.infer<typeof recoveryDefinitionSchema>;
export type ResourcesDocument = z.infer<typeof resourcesDocumentSchema>;
export type EffectDefinition = z.infer<typeof effectDefinitionSchema>;
export type EffectDurationDefinition = z.infer<typeof durationDefinitionSchema>;
export type EffectsDocument = z.infer<typeof effectsDocumentSchema>;
```

Create `src/character-state/definition-loader.ts`:

```ts
import fs from 'node:fs';
import YAML from 'yaml';
import {
  effectsDocumentSchema,
  resourcesDocumentSchema,
  type EffectsDocument,
  type ResourcesDocument
} from './types.js';

export function loadCharacterStateDefinitions(input: {
  resourcesPath: string;
  effectsPath: string;
}): {
  resources: ResourcesDocument;
  effects: EffectsDocument;
} {
  const rawResources = YAML.parse(fs.readFileSync(input.resourcesPath, 'utf8'));
  const rawEffects = YAML.parse(fs.readFileSync(input.effectsPath, 'utf8'));

  return {
    resources: resourcesDocumentSchema.parse(rawResources),
    effects: effectsDocumentSchema.parse(rawEffects)
  };
}
```

Modify `src/modules/types.ts` to add loaded definitions:

```ts
import type { EffectsDocument, ResourcesDocument } from '../character-state/types.js';

export type LoadedSystemModule = ModuleManifest & {
  rootDir: string;
  promptsRoot: string;
  character: {
    schemaPath: string;
    creationPath: string;
    mappings: z.infer<typeof characterMappingsSchema>;
  };
  resources: ResourcesDocument;
  effects: EffectsDocument;
  resolution?: {
    profilesPath: string;
    profiles: ResolutionProfile[];
  };
  rules: ModuleRule[];
};
```

Modify `src/modules/module-loader.ts` to load definitions:

```ts
import { loadCharacterStateDefinitions } from '../character-state/definition-loader.js';

  const resourcesPath = assertReadableModulePath(
    rootDir,
    manifest.schema.resources,
    'file',
    'schema.resources'
  );
  const effectsPath = assertReadableModulePath(
    rootDir,
    manifest.schema.effects,
    'file',
    'schema.effects'
  );
  const stateDefinitions = loadCharacterStateDefinitions({
    resourcesPath,
    effectsPath
  });

  return {
    ...manifest,
    rootDir,
    promptsRoot,
    character: {
      schemaPath: characterSchemaPath,
      creationPath: characterCreationPath,
      mappings: manifest.character.mappings
    },
    resources: stateDefinitions.resources,
    effects: stateDefinitions.effects,
    resolution: resolutionProfilesPath
      ? {
          profilesPath: resolutionProfilesPath,
          profiles: loadResolutionProfiles(resolutionProfilesPath)
        }
      : undefined,
    rules
  };
```

Replace `systems/example-fantasy/0.2.0/schema/resources.yaml` with:

```yaml
resources:
  - id: stamina
    visibility: public
    initialValue:
      kind: fixed
      value: 6
    maxValue:
      kind: fixed
      value: 6
recoveries:
  - id: breather
    requirements:
      minimumElapsed:
        unit: minute
        amount: 10
      interruptionsInvalidate: true
    resourceChanges:
      - resourceId: stamina
        mode: restore_to_max
```

Replace `systems/example-fantasy/0.2.0/schema/effects.yaml` with:

```yaml
effects:
  - id: watchful_focus
    visibility: public
    exclusiveSlotKey: focus
    exclusiveBehavior: supersede
    duration:
      kind: step_count
      counter: round
      amount: 10
```

Remove the `resources` block from:

- `systems/example-fantasy/0.2.0/schema/character.yaml`
- `characters/library/example-fantasy/apprentice-scout.yaml`
- `src/characters/creation-service.ts` `createBaseSheet()`

Also remove the explicit `stamina` entry from `systems/example-fantasy/0.2.0/module.yaml`:

```yaml
character:
  creation: creation/character.yaml
  mappings:
    displayName: /identity/name
    summary:
      - /identity/archetype
      - /narrative/origin
    primaryTraits:
      - /mechanics/core
```

- [ ] **Step 4: Run the targeted tests to verify they pass**

Run:

```bash
npm test -- tests/character-state/definition-loader.test.ts tests/modules/module-loader.test.ts tests/characters/creation-service.test.ts tests/characters/schema-validator.test.ts
```

Expected: PASS

- [ ] **Step 5: Commit**

Run:

```bash
git add src/character-state/types.ts src/character-state/definition-loader.ts src/modules/types.ts src/modules/module-loader.ts systems/example-fantasy/0.2.0/module.yaml systems/example-fantasy/0.2.0/schema/resources.yaml systems/example-fantasy/0.2.0/schema/effects.yaml systems/example-fantasy/0.2.0/schema/character.yaml characters/library/example-fantasy/apprentice-scout.yaml src/characters/creation-service.ts tests/character-state/definition-loader.test.ts tests/modules/module-loader.test.ts tests/characters/creation-service.test.ts tests/characters/schema-validator.test.ts
git commit -m "feat: load module-owned resource and effect definitions"
```

## Task 2: Add Runtime State Tables And Repositories

**Files:**
- Create: `src/db/migrations/0008_resource_effect_runtime.sql`
- Create: `src/db/repositories/character-resource-repository.ts`
- Create: `src/db/repositories/character-effect-repository.ts`
- Create: `tests/db/character-state-repositories.test.ts`
- Modify: `tests/db/game-db.test.ts`

- [ ] **Step 1: Write the failing repository and migration tests**

Create `tests/db/character-state-repositories.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createCharacterResourceRepository } from '../../src/db/repositories/character-resource-repository.js';
import { createCharacterEffectRepository } from '../../src/db/repositories/character-effect-repository.js';

function seedRuntimeCharacter() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const campaignId = campaigns.create({ name: 'Ashfall', playMode: 'solo' });

  characters.upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      identity: { name: 'Nim', archetype: 'Scout' },
      narrative: { origin: 'Road warden camp' },
      mechanics: { core: { focus: 'awareness' } }
    },
    derivedCache: {}
  });

  return { db, resourceRepo: createCharacterResourceRepository(db), effectRepo: createCharacterEffectRepository(db) };
}

describe('character state repositories', () => {
  it('stores one runtime resource row per character and resource id', () => {
    const { resourceRepo } = seedRuntimeCharacter();

    resourceRepo.upsert({
      characterId: 'pc_1',
      resourceId: 'stamina',
      currentValue: 6,
      maxValue: 6,
      visibility: 'public'
    });

    expect(resourceRepo.get('pc_1', 'stamina')).toEqual(
      expect.objectContaining({
        characterId: 'pc_1',
        resourceId: 'stamina',
        currentValue: 6,
        maxValue: 6
      })
    );
  });

  it('enforces one active effect per exclusive slot per character', () => {
    const { effectRepo } = seedRuntimeCharacter();

    effectRepo.create({
      id: 'fx_1',
      characterId: 'pc_1',
      effectId: 'watchful_focus',
      status: 'active',
      visibility: 'public',
      exclusiveSlotKey: 'focus',
      durationJson: JSON.stringify({ kind: 'step_count', counter: 'round', remaining: 10 }),
      stateJson: '{}',
      appliedAt: '2026-04-19T10:00:00.000Z'
    });

    expect(() =>
      effectRepo.create({
        id: 'fx_2',
        characterId: 'pc_1',
        effectId: 'second_focus',
        status: 'active',
        visibility: 'public',
        exclusiveSlotKey: 'focus',
        durationJson: JSON.stringify({ kind: 'indefinite' }),
        stateJson: '{}',
        appliedAt: '2026-04-19T10:05:00.000Z'
      })
    ).toThrow();
  });
});
```

Update `tests/db/game-db.test.ts` migration-order expectation to include:

```ts
      '0008_resource_effect_runtime.sql'
```

- [ ] **Step 2: Run the targeted database tests to verify failure**

Run:

```bash
npm test -- tests/db/character-state-repositories.test.ts tests/db/game-db.test.ts
```

Expected:

- repository test FAIL because the new repositories and migration do not exist
- migration-order expectation FAIL because `0008_resource_effect_runtime.sql` is missing

- [ ] **Step 3: Add the migration and repositories**

Create `src/db/migrations/0008_resource_effect_runtime.sql`:

```sql
CREATE TABLE IF NOT EXISTS character_resource_states (
  character_id TEXT NOT NULL REFERENCES runtime_characters(id) ON DELETE CASCADE,
  resource_id TEXT NOT NULL,
  current_value INTEGER NOT NULL CHECK (current_value >= 0),
  max_value INTEGER NOT NULL CHECK (max_value >= 0),
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (character_id, resource_id),
  CHECK (current_value <= max_value)
);

CREATE INDEX IF NOT EXISTS idx_character_resource_states_character
ON character_resource_states (character_id);

CREATE TABLE IF NOT EXISTS character_effect_states (
  id TEXT PRIMARY KEY,
  character_id TEXT NOT NULL REFERENCES runtime_characters(id) ON DELETE CASCADE,
  effect_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'expired', 'removed', 'superseded')),
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')),
  exclusive_slot_key TEXT,
  duration_json TEXT NOT NULL,
  state_json TEXT NOT NULL DEFAULT '{}',
  applied_at TEXT NOT NULL,
  ended_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_character_effect_states_character
ON character_effect_states (character_id, status, applied_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_character_effect_states_active_slot
ON character_effect_states (character_id, exclusive_slot_key)
WHERE status = 'active' AND exclusive_slot_key IS NOT NULL;
```

Create `src/db/repositories/character-resource-repository.ts`:

```ts
import type { Visibility } from '../../audit/types.js';
import type { GameDb } from '../database.js';

export type CharacterResourceStateRow = {
  characterId: string;
  resourceId: string;
  currentValue: number;
  maxValue: number;
  visibility: Visibility;
  createdAt: string;
  updatedAt: string;
};

export function createCharacterResourceRepository(db: GameDb) {
  return {
    upsert(input: {
      characterId: string;
      resourceId: string;
      currentValue: number;
      maxValue: number;
      visibility: Visibility;
    }) {
      db.prepare(
        `INSERT INTO character_resource_states (
           character_id,
           resource_id,
           current_value,
           max_value,
           visibility
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(character_id, resource_id) DO UPDATE SET
           current_value = excluded.current_value,
           max_value = excluded.max_value,
           visibility = excluded.visibility,
           updated_at = CURRENT_TIMESTAMP`
      ).run(
        input.characterId,
        input.resourceId,
        input.currentValue,
        input.maxValue,
        input.visibility
      );
    },
    get(characterId: string, resourceId: string) {
      const row = db.prepare(
        `SELECT
           character_id AS characterId,
           resource_id AS resourceId,
           current_value AS currentValue,
           max_value AS maxValue,
           visibility,
           created_at AS createdAt,
           updated_at AS updatedAt
         FROM character_resource_states
         WHERE character_id = ? AND resource_id = ?`
      ).get(characterId, resourceId) as CharacterResourceStateRow | undefined;

      return row ?? null;
    },
    listByCharacter(characterId: string) {
      return db.prepare(
        `SELECT
           character_id AS characterId,
           resource_id AS resourceId,
           current_value AS currentValue,
           max_value AS maxValue,
           visibility,
           created_at AS createdAt,
           updated_at AS updatedAt
         FROM character_resource_states
         WHERE character_id = ?
         ORDER BY resource_id`
      ).all(characterId) as CharacterResourceStateRow[];
    }
  };
}
```

Create `src/db/repositories/character-effect-repository.ts`:

```ts
import type { Visibility } from '../../audit/types.js';
import type { GameDb } from '../database.js';

export type CharacterEffectStateRow = {
  id: string;
  characterId: string;
  effectId: string;
  status: 'active' | 'expired' | 'removed' | 'superseded';
  visibility: Visibility;
  exclusiveSlotKey: string | null;
  durationJson: string;
  stateJson: string;
  appliedAt: string;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export function createCharacterEffectRepository(db: GameDb) {
  return {
    create(input: {
      id: string;
      characterId: string;
      effectId: string;
      status: 'active' | 'expired' | 'removed' | 'superseded';
      visibility: Visibility;
      exclusiveSlotKey?: string;
      durationJson: string;
      stateJson: string;
      appliedAt: string;
      endedAt?: string | null;
    }) {
      db.prepare(
        `INSERT INTO character_effect_states (
           id,
           character_id,
           effect_id,
           status,
           visibility,
           exclusive_slot_key,
           duration_json,
           state_json,
           applied_at,
           ended_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        input.id,
        input.characterId,
        input.effectId,
        input.status,
        input.visibility,
        input.exclusiveSlotKey ?? null,
        input.durationJson,
        input.stateJson,
        input.appliedAt,
        input.endedAt ?? null
      );
    },
    get(id: string) {
      const row = db.prepare(
        `SELECT
           id,
           character_id AS characterId,
           effect_id AS effectId,
           status,
           visibility,
           exclusive_slot_key AS exclusiveSlotKey,
           duration_json AS durationJson,
           state_json AS stateJson,
           applied_at AS appliedAt,
           ended_at AS endedAt,
           created_at AS createdAt,
           updated_at AS updatedAt
         FROM character_effect_states
         WHERE id = ?`
      ).get(id) as CharacterEffectStateRow | undefined;

      return row ?? null;
    },
    listByCharacter(characterId: string) {
      return db.prepare(
        `SELECT
           id,
           character_id AS characterId,
           effect_id AS effectId,
           status,
           visibility,
           exclusive_slot_key AS exclusiveSlotKey,
           duration_json AS durationJson,
           state_json AS stateJson,
           applied_at AS appliedAt,
           ended_at AS endedAt,
           created_at AS createdAt,
           updated_at AS updatedAt
         FROM character_effect_states
         WHERE character_id = ?
         ORDER BY applied_at, id`
      ).all(characterId) as CharacterEffectStateRow[];
    },
    listActiveByCharacter(characterId: string) {
      return db.prepare(
        `SELECT
           id,
           character_id AS characterId,
           effect_id AS effectId,
           status,
           visibility,
           exclusive_slot_key AS exclusiveSlotKey,
           duration_json AS durationJson,
           state_json AS stateJson,
           applied_at AS appliedAt,
           ended_at AS endedAt,
           created_at AS createdAt,
           updated_at AS updatedAt
         FROM character_effect_states
         WHERE character_id = ? AND status = 'active'
         ORDER BY applied_at, id`
      ).all(characterId) as CharacterEffectStateRow[];
    }
  };
}
```

- [ ] **Step 4: Run the targeted database tests to verify they pass**

Run:

```bash
npm test -- tests/db/character-state-repositories.test.ts tests/db/game-db.test.ts
```

Expected: PASS

- [ ] **Step 5: Commit**

Run:

```bash
git add src/db/migrations/0008_resource_effect_runtime.sql src/db/repositories/character-resource-repository.ts src/db/repositories/character-effect-repository.ts tests/db/character-state-repositories.test.ts tests/db/game-db.test.ts
git commit -m "feat: add runtime resource and effect tables"
```

## Task 3: Project Static Character Data Into Runtime State And Reconcile On Reload

**Files:**
- Create: `src/character-state/projection-service.ts`
- Modify: `src/characters/service.ts`
- Create: `tests/character-state/projection-service.test.ts`
- Modify: `tests/characters/service.test.ts`

- [ ] **Step 1: Write the failing projection and reload tests**

Create `tests/character-state/projection-service.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createCharacterResourceRepository } from '../../src/db/repositories/character-resource-repository.js';
import { createCharacterEffectRepository } from '../../src/db/repositories/character-effect-repository.js';
import { createCharacterStateProjectionService } from '../../src/character-state/projection-service.js';

function seedCharacter() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const campaignId = campaigns.create({ name: 'Ashfall', playMode: 'solo' });

  characters.upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      identity: { name: 'Nim', archetype: 'Scout' },
      narrative: { origin: 'Road warden camp' },
      mechanics: { core: { focus: 'awareness' } }
    },
    derivedCache: {}
  });

  return { db, characters };
}

describe('createCharacterStateProjectionService', () => {
  it('seeds missing resource rows from module definitions', () => {
    const { db, characters } = seedCharacter();
    const resourceRepo = createCharacterResourceRepository(db);
    const effectRepo = createCharacterEffectRepository(db);
    const service = createCharacterStateProjectionService({
      resourceRepo,
      effectRepo,
      resources: {
        resources: [
          {
            id: 'stamina',
            visibility: 'public',
            initialValue: { kind: 'fixed', value: 6 },
            maxValue: { kind: 'fixed', value: 6 }
          }
        ],
        recoveries: []
      },
      effects: { effects: [] }
    });

    const result = service.reconcileCharacterState({
      character: characters.get('pc_1')!,
      trigger: 'created'
    });

    expect(result.initializedResources).toEqual(['stamina']);
    expect(resourceRepo.get('pc_1', 'stamina')).toEqual(
      expect.objectContaining({ currentValue: 6, maxValue: 6 })
    );
  });

  it('preserves current values on reload and clamps only when max drops', () => {
    const { db, characters } = seedCharacter();
    const resourceRepo = createCharacterResourceRepository(db);
    const effectRepo = createCharacterEffectRepository(db);

    resourceRepo.upsert({
      characterId: 'pc_1',
      resourceId: 'stamina',
      currentValue: 5,
      maxValue: 6,
      visibility: 'public'
    });

    const service = createCharacterStateProjectionService({
      resourceRepo,
      effectRepo,
      resources: {
        resources: [
          {
            id: 'stamina',
            visibility: 'public',
            initialValue: { kind: 'fixed', value: 6 },
            maxValue: { kind: 'fixed', value: 4 }
          }
        ],
        recoveries: []
      },
      effects: { effects: [] }
    });

    const result = service.reconcileCharacterState({
      character: characters.get('pc_1')!,
      trigger: 'reloaded'
    });

    expect(result.clampedResources).toEqual([
      expect.objectContaining({
        resourceId: 'stamina',
        fromCurrentValue: 5,
        toCurrentValue: 4
      })
    ]);
    expect(resourceRepo.get('pc_1', 'stamina')).toEqual(
      expect.objectContaining({ currentValue: 4, maxValue: 4 })
    );
  });

  it('fails reconciliation when live runtime state is orphaned from module definitions', () => {
    const { db, characters } = seedCharacter();
    const resourceRepo = createCharacterResourceRepository(db);
    const effectRepo = createCharacterEffectRepository(db);

    resourceRepo.upsert({
      characterId: 'pc_1',
      resourceId: 'mana',
      currentValue: 1,
      maxValue: 1,
      visibility: 'public'
    });

    const service = createCharacterStateProjectionService({
      resourceRepo,
      effectRepo,
      resources: {
        resources: [
          {
            id: 'stamina',
            visibility: 'public',
            initialValue: { kind: 'fixed', value: 6 },
            maxValue: { kind: 'fixed', value: 6 }
          }
        ],
        recoveries: []
      },
      effects: { effects: [] }
    });

    expect(() =>
      service.reconcileCharacterState({
        character: characters.get('pc_1')!,
        trigger: 'reloaded'
      })
    ).toThrowError(/without definitions/i);
  });
});
```

Update `tests/characters/service.test.ts` setup to create runtime-state collaborators:

```ts
import { createCharacterResourceRepository } from '../../src/db/repositories/character-resource-repository.js';
import { createCharacterEffectRepository } from '../../src/db/repositories/character-effect-repository.js';
import { createCharacterStateProjectionService } from '../../src/character-state/projection-service.js';
```

Inside the test, after `const repo = createCharacterRepository(db);`, add:

```ts
    const resourceRepo = createCharacterResourceRepository(db);
    const effectRepo = createCharacterEffectRepository(db);
    const projectionService = createCharacterStateProjectionService({
      resourceRepo,
      effectRepo,
      resources: system.resources,
      effects: system.effects
    });
```

And construct the service as:

```ts
    const service = createCharacterService({
      dataDir,
      repo,
      projectionService,
      system
    });
```

Then assert:

```ts
    expect(repo.get(characterId)?.moduleSheet).toEqual({
      identity: { name: 'Tamsin Vale', archetype: 'Scout' },
      narrative: { origin: 'Border watch apprentice', backstory: expect.any(String) },
      mechanics: { core: { focus: 'awareness' } }
    });
```

Also add:

```ts
    expect(resourceRepo.get(characterId, 'stamina')).toEqual(
      expect.objectContaining({
        currentValue: 6,
        maxValue: 6
      })
    );
```

- [ ] **Step 2: Run the targeted tests to verify failure**

Run:

```bash
npm test -- tests/character-state/projection-service.test.ts tests/characters/service.test.ts
```

Expected:

- projection test FAIL because `src/character-state/projection-service.ts` does not exist
- character service test FAIL because import/reload does not seed runtime resource state

- [ ] **Step 3: Implement projection and wire it into character service**

Create `src/character-state/projection-service.ts`:

```ts
import { getPointer } from '../characters/json-pointer.js';
import type { RuntimeCharacter } from '../characters/types.js';
import type { EffectsDocument, ResourceDefinition, ResourcesDocument } from './types.js';
import type { createCharacterResourceRepository } from '../db/repositories/character-resource-repository.js';
import type { createCharacterEffectRepository } from '../db/repositories/character-effect-repository.js';

function resolveNumericSource(
  source: ResourceDefinition['initialValue'],
  character: RuntimeCharacter
) {
  if (source.kind === 'fixed') {
    return source.value;
  }

  const root = source.source === 'module_sheet' ? character.moduleSheet : character.derivedCache;
  const value = getPointer(root, source.path);

  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return value;
  }

  return source.default ?? 0;
}

export function createCharacterStateProjectionService(input: {
  resourceRepo: ReturnType<typeof createCharacterResourceRepository>;
  effectRepo: ReturnType<typeof createCharacterEffectRepository>;
  resources: ResourcesDocument;
  effects: EffectsDocument;
}) {
  const resourceIds = new Set(input.resources.resources.map((entry) => entry.id));
  const effectIds = new Set(input.effects.effects.map((entry) => entry.id));

  return {
    reconcileCharacterState(inputValue: {
      character: RuntimeCharacter;
      trigger: 'created' | 'imported' | 'reloaded';
    }) {
      const initializedResources: string[] = [];
      const clampedResources: Array<{
        resourceId: string;
        fromCurrentValue: number;
        toCurrentValue: number;
      }> = [];

      for (const definition of input.resources.resources) {
        const existing = input.resourceRepo.get(inputValue.character.id, definition.id);
        const maxValue = resolveNumericSource(definition.maxValue, inputValue.character);

        if (!existing) {
          const initialValue = Math.min(
            resolveNumericSource(definition.initialValue, inputValue.character),
            maxValue
          );

          input.resourceRepo.upsert({
            characterId: inputValue.character.id,
            resourceId: definition.id,
            currentValue: initialValue,
            maxValue,
            visibility: definition.visibility
          });
          initializedResources.push(definition.id);
          continue;
        }

        const nextCurrentValue = Math.min(existing.currentValue, maxValue);
        input.resourceRepo.upsert({
          characterId: existing.characterId,
          resourceId: existing.resourceId,
          currentValue: nextCurrentValue,
          maxValue,
          visibility: existing.visibility
        });

        if (nextCurrentValue !== existing.currentValue) {
          clampedResources.push({
            resourceId: existing.resourceId,
            fromCurrentValue: existing.currentValue,
            toCurrentValue: nextCurrentValue
          });
        }
      }

      const orphanedResources = input.resourceRepo
        .listByCharacter(inputValue.character.id)
        .filter((entry) => !resourceIds.has(entry.resourceId));

      if (orphanedResources.length > 0) {
        throw new Error(
          `Cannot reconcile runtime resources without definitions: ${orphanedResources.map((entry) => entry.resourceId).join(', ')}`
        );
      }

      const invalidEffects = input.effectRepo
        .listActiveByCharacter(inputValue.character.id)
        .filter((entry) => !effectIds.has(entry.effectId));

      if (invalidEffects.length > 0) {
        throw new Error(
          `Cannot reconcile active effects without definitions: ${invalidEffects.map((entry) => entry.effectId).join(', ')}`
        );
      }

      return {
        trigger: inputValue.trigger,
        initializedResources,
        clampedResources
      };
    }
  };
}
```

Modify `src/characters/service.ts` constructor and write-paths:

```ts
type CharacterServiceOptions = {
  dataDir: string;
  repo: CharacterRepositoryLike;
  projectionService: {
    reconcileCharacterState(input: {
      character: RuntimeCharacterRecord;
      trigger: 'created' | 'imported' | 'reloaded';
    }): {
      trigger: 'created' | 'imported' | 'reloaded';
      initializedResources: string[];
      clampedResources: Array<{
        resourceId: string;
        fromCurrentValue: number;
        toCurrentValue: number;
      }>;
    };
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
  };
};
```

After each `repo.upsert(...)`, reconcile and return the summary:

```ts
      const record = {
        id,
        campaignId: input.campaignId,
        systemModuleId: options.system.id,
        systemModuleVersion: options.system.version,
        kind: 'player',
        sheetVersion: 1,
        moduleSheet,
        derivedCache: {
          displayName: summary.displayName,
          summary: summary.summary
        }
      };

      options.repo.upsert(record);
      const reconciliation = options.projectionService.reconcileCharacterState({
        character: record,
        trigger: 'created'
      });

      return { characterId: id, reconciliation };
```

Apply the same shape to `importLibraryCharacter()`:

```ts
      const record = {
        id,
        campaignId: input.campaignId,
        systemModuleId: options.system.id,
        systemModuleVersion: options.system.version,
        kind: 'player',
        sheetVersion: 1,
        sourceLibraryId: input.templateId,
        moduleSheet,
        derivedCache: {
          displayName: summary.displayName,
          summary: summary.summary
        }
      };

      options.repo.upsert(record);
      const reconciliation = options.projectionService.reconcileCharacterState({
        character: record,
        trigger: 'imported'
      });

      return { characterId: id, reconciliation };
```

And change `reloadCharacter()` to return:

```ts
      const nextRecord = {
        ...character,
        sheetVersion: character.sheetVersion + 1,
        moduleSheet,
        derivedCache: {
          displayName: summary.displayName,
          summary: summary.summary
        }
      };

      options.repo.upsert(nextRecord);
      const reconciliation = options.projectionService.reconcileCharacterState({
        character: nextRecord,
        trigger: 'reloaded'
      });

      return { reconciliation };
```

- [ ] **Step 4: Run the targeted tests to verify they pass**

Run:

```bash
npm test -- tests/character-state/projection-service.test.ts tests/characters/service.test.ts
```

Expected: PASS

- [ ] **Step 5: Commit**

Run:

```bash
git add src/character-state/projection-service.ts src/characters/service.ts tests/character-state/projection-service.test.ts tests/characters/service.test.ts
git commit -m "feat: project static characters into runtime state"
```

## Task 4: Add Resource-State Mutation Services

**Files:**
- Create: `src/character-state/resource-state-service.ts`
- Create: `tests/character-state/resource-state-service.test.ts`
- Modify: `tests/engine/tool-registry.test.ts`

- [ ] **Step 1: Write the failing resource-state service and registry tests**

Create `tests/character-state/resource-state-service.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createCharacterResourceRepository } from '../../src/db/repositories/character-resource-repository.js';
import { createResourceStateService } from '../../src/character-state/resource-state-service.js';

function seedService() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const campaignId = campaigns.create({ name: 'Ashfall', playMode: 'solo' });

  characters.upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      identity: { name: 'Nim', archetype: 'Scout' },
      narrative: { origin: 'Road warden camp' },
      mechanics: { core: { focus: 'awareness' } }
    },
    derivedCache: {}
  });

  const repo = createCharacterResourceRepository(db);
  repo.upsert({
    characterId: 'pc_1',
    resourceId: 'stamina',
    currentValue: 6,
    maxValue: 6,
    visibility: 'public'
  });

  return createResourceStateService({
    resourceRepo: repo,
    resourceDefinitions: [
      {
        id: 'stamina',
        visibility: 'public',
        initialValue: { kind: 'fixed', value: 6 },
        maxValue: { kind: 'fixed', value: 6 }
      }
    ]
  });
}

describe('createResourceStateService', () => {
  it('spends a resource and returns structured before and after values', () => {
    const service = seedService();

    expect(
      service.spendResource({
        characterId: 'pc_1',
        resourceId: 'stamina',
        amount: 2,
        reasonCode: 'ability_used'
      })
    ).toMatchObject({
      characterId: 'pc_1',
      resourceId: 'stamina',
      changeKind: 'spent',
      before: { currentValue: 6, maxValue: 6 },
      after: { currentValue: 4, maxValue: 6 },
      reasonCode: 'ability_used'
    });
  });

  it('rejects overspending', () => {
    const service = seedService();

    expect(() =>
      service.spendResource({
        characterId: 'pc_1',
        resourceId: 'stamina',
        amount: 7,
        reasonCode: 'too_much'
      })
    ).toThrowError(/insufficient/i);
  });
});
```

Update `tests/engine/tool-registry.test.ts`:

```ts
  it('routes resource tools to provided handlers', async () => {
    const registry = createToolRegistry({
      lookupRule: async () => [],
      loadScene: async () => ({}),
      saveScene: async () => ({}),
      saveCheckpoint: async () => 'cp-1',
      loadCheckpoint: async () => ({}),
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc.yaml' }),
      reloadCharacter: async () => ({ ok: true }),
      getCharacterRuntimeState: async () => ({ characterId: 'pc_1', resources: [], effects: [] }),
      spendResource: async () => ({ ok: true, changeKind: 'spent' }),
      restoreResource: async () => ({ ok: true, changeKind: 'restored' }),
      setResourceValue: async () => ({ ok: true, changeKind: 'set' }),
      applyEffect: async () => ({ ok: true }),
      removeEffect: async () => ({ ok: true }),
      evaluateEffectExpiry: async () => ({ expiringEffectIds: [], durationUpdates: [] }),
      expireEffects: async () => ({ expiredEffectIds: [] }),
      applyRecovery: async () => ({ ok: true }),
      resolveCheck: async () => ({ kind: 'check', profileId: 'x' } as any),
      resolveSave: async () => ({ kind: 'save', profileId: 'x' } as any),
      resolveAttack: async () => ({ kind: 'attack', profileId: 'x' } as any),
      resolveContest: async () => ({ kind: 'contest', profileId: 'x' } as any)
    });

    await expect(
      registry.execute('spend_resource', {
        characterId: 'pc_1',
        resourceId: 'stamina',
        amount: 1,
        reasonCode: 'ability_used'
      })
    ).resolves.toEqual({ ok: true, changeKind: 'spent' });
  });
```

- [ ] **Step 2: Run the targeted tests to verify failure**

Run:

```bash
npm test -- tests/character-state/resource-state-service.test.ts tests/engine/tool-registry.test.ts
```

Expected:

- resource-state test FAIL because `src/character-state/resource-state-service.ts` does not exist
- tool-registry test FAIL because the new handler names do not exist in `ToolDeps`

- [ ] **Step 3: Implement the resource-state service and registry handlers**

Create `src/character-state/resource-state-service.ts`:

```ts
import type { createCharacterResourceRepository } from '../db/repositories/character-resource-repository.js';
import type { ResourceDefinition } from './types.js';

export function createResourceStateService(input: {
  resourceRepo: ReturnType<typeof createCharacterResourceRepository>;
  resourceDefinitions: ResourceDefinition[];
}) {
  const definitions = new Map(
    input.resourceDefinitions.map((definition) => [definition.id, definition] as const)
  );

  function getDefinition(resourceId: string) {
    const definition = definitions.get(resourceId);
    if (!definition) {
      throw new Error(`Unknown resource definition: ${resourceId}`);
    }
    return definition;
  }

  function getExisting(characterId: string, resourceId: string) {
    const existing = input.resourceRepo.get(characterId, resourceId);
    if (!existing) {
      throw new Error(`Runtime resource not found: ${characterId}/${resourceId}`);
    }
    return existing;
  }

  return {
    listCharacterResources(characterId: string) {
      return input.resourceRepo.listByCharacter(characterId);
    },
    spendResource(inputValue: {
      characterId: string;
      resourceId: string;
      amount: number;
      reasonCode: string;
    }) {
      getDefinition(inputValue.resourceId);
      const existing = getExisting(inputValue.characterId, inputValue.resourceId);

      if (inputValue.amount <= 0) {
        throw new Error('Resource spend amount must be greater than zero');
      }
      if (existing.currentValue < inputValue.amount) {
        throw new Error(`Insufficient resource: ${inputValue.resourceId}`);
      }

      const nextCurrentValue = existing.currentValue - inputValue.amount;
      input.resourceRepo.upsert({
        characterId: existing.characterId,
        resourceId: existing.resourceId,
        currentValue: nextCurrentValue,
        maxValue: existing.maxValue,
        visibility: existing.visibility
      });

      return {
        characterId: existing.characterId,
        resourceId: existing.resourceId,
        changeKind: 'spent' as const,
        before: { currentValue: existing.currentValue, maxValue: existing.maxValue },
        after: { currentValue: nextCurrentValue, maxValue: existing.maxValue },
        reasonCode: inputValue.reasonCode,
        visibility: existing.visibility
      };
    },
    restoreResource(inputValue: {
      characterId: string;
      resourceId: string;
      amount: number;
      reasonCode: string;
    }) {
      getDefinition(inputValue.resourceId);
      const existing = getExisting(inputValue.characterId, inputValue.resourceId);
      const nextCurrentValue = Math.min(existing.currentValue + inputValue.amount, existing.maxValue);

      input.resourceRepo.upsert({
        characterId: existing.characterId,
        resourceId: existing.resourceId,
        currentValue: nextCurrentValue,
        maxValue: existing.maxValue,
        visibility: existing.visibility
      });

      return {
        characterId: existing.characterId,
        resourceId: existing.resourceId,
        changeKind: 'restored' as const,
        before: { currentValue: existing.currentValue, maxValue: existing.maxValue },
        after: { currentValue: nextCurrentValue, maxValue: existing.maxValue },
        reasonCode: inputValue.reasonCode,
        visibility: existing.visibility
      };
    },
    setResourceValue(inputValue: {
      characterId: string;
      resourceId: string;
      value: number;
      reasonCode: string;
    }) {
      getDefinition(inputValue.resourceId);
      const existing = getExisting(inputValue.characterId, inputValue.resourceId);

      if (inputValue.value < 0 || inputValue.value > existing.maxValue) {
        throw new Error(`Resource value out of bounds: ${inputValue.resourceId}`);
      }

      input.resourceRepo.upsert({
        characterId: existing.characterId,
        resourceId: existing.resourceId,
        currentValue: inputValue.value,
        maxValue: existing.maxValue,
        visibility: existing.visibility
      });

      return {
        characterId: existing.characterId,
        resourceId: existing.resourceId,
        changeKind: 'set' as const,
        before: { currentValue: existing.currentValue, maxValue: existing.maxValue },
        after: { currentValue: inputValue.value, maxValue: existing.maxValue },
        reasonCode: inputValue.reasonCode,
        visibility: existing.visibility
      };
    }
  };
}
```

Modify `src/engine/tool-registry.ts` `ToolDeps` and `execute()`:

```ts
  getCharacterRuntimeState: (input: { characterId: string }) => Promise<unknown>;
  spendResource: (input: {
    characterId: string;
    resourceId: string;
    amount: number;
    reasonCode: string;
  }) => Promise<unknown>;
  restoreResource: (input: {
    characterId: string;
    resourceId: string;
    amount: number;
    reasonCode: string;
  }) => Promise<unknown>;
  setResourceValue: (input: {
    characterId: string;
    resourceId: string;
    value: number;
    reasonCode: string;
  }) => Promise<unknown>;
```

Add handlers:

```ts
        case 'get_character_runtime_state':
          return deps.getCharacterRuntimeState({ characterId: String(input.characterId) });
        case 'spend_resource':
          return deps.spendResource({
            characterId: String(input.characterId),
            resourceId: String(input.resourceId),
            amount: Number(input.amount),
            reasonCode: String(input.reasonCode)
          });
        case 'restore_resource':
          return deps.restoreResource({
            characterId: String(input.characterId),
            resourceId: String(input.resourceId),
            amount: Number(input.amount),
            reasonCode: String(input.reasonCode)
          });
        case 'set_resource_value':
          return deps.setResourceValue({
            characterId: String(input.characterId),
            resourceId: String(input.resourceId),
            value: Number(input.value),
            reasonCode: String(input.reasonCode)
          });
```

- [ ] **Step 4: Run the targeted tests to verify they pass**

Run:

```bash
npm test -- tests/character-state/resource-state-service.test.ts tests/engine/tool-registry.test.ts
```

Expected: PASS

- [ ] **Step 5: Commit**

Run:

```bash
git add src/character-state/resource-state-service.ts src/engine/tool-registry.ts tests/character-state/resource-state-service.test.ts tests/engine/tool-registry.test.ts
git commit -m "feat: add deterministic resource state mutations"
```

## Task 5: Add Effect Lifecycle And Expiry Services

**Files:**
- Create: `src/character-state/effect-state-service.ts`
- Create: `tests/character-state/effect-state-service.test.ts`
- Modify: `tests/engine/tool-registry.test.ts`

- [ ] **Step 1: Write the failing effect-state tests**

Create `tests/character-state/effect-state-service.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createCharacterEffectRepository } from '../../src/db/repositories/character-effect-repository.js';
import { createEffectStateService } from '../../src/character-state/effect-state-service.js';

function seedService() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const campaignId = campaigns.create({ name: 'Ashfall', playMode: 'solo' });

  characters.upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      identity: { name: 'Nim', archetype: 'Scout' },
      narrative: { origin: 'Road warden camp' },
      mechanics: { core: { focus: 'awareness' } }
    },
    derivedCache: {}
  });

  return createEffectStateService({
    effectRepo: createCharacterEffectRepository(db),
    effectDefinitions: [
      {
        id: 'watchful_focus',
        visibility: 'public',
        exclusiveSlotKey: 'focus',
        exclusiveBehavior: 'supersede',
        duration: {
          kind: 'step_count',
          counter: 'round',
          amount: 10
        }
      },
      {
        id: 'warded_focus',
        visibility: 'public',
        exclusiveSlotKey: 'focus',
        exclusiveBehavior: 'reject',
        duration: { kind: 'indefinite' }
      }
    ]
  });
}

describe('createEffectStateService', () => {
  it('applies an effect and records active runtime state', () => {
    const service = seedService();

    expect(
      service.applyEffect({
        characterId: 'pc_1',
        effectId: 'watchful_focus',
        reasonCode: 'ability_used'
      })
    ).toMatchObject({
      effectId: 'watchful_focus',
      changeKind: 'applied',
      status: 'active'
    });
  });

  it('supersedes the existing effect in a shared exclusive slot when configured', () => {
    const service = seedService();
    const first = service.applyEffect({
      characterId: 'pc_1',
      effectId: 'watchful_focus',
      reasonCode: 'first_cast'
    });

    const second = service.applyEffect({
      characterId: 'pc_1',
      effectId: 'watchful_focus',
      reasonCode: 'second_cast'
    });

    expect(second.supersededEffectStateId).toBe(first.effectStateId);
  });

  it('evaluates step-count expiry from explicit progression context', () => {
    const service = seedService();
    const applied = service.applyEffect({
      characterId: 'pc_1',
      effectId: 'watchful_focus',
      reasonCode: 'ability_used'
    });

    expect(
      service.evaluateEffectExpiry({
        characterId: 'pc_1',
        context: { kind: 'step_advanced', counter: 'round', amount: 10 }
      })
    ).toEqual({
      expiringEffectIds: [applied.effectStateId],
      durationUpdates: []
    });
  });
});
```

Update `tests/engine/tool-registry.test.ts` to add:

```ts
    await expect(
      registry.execute('apply_effect', {
        characterId: 'pc_1',
        effectId: 'watchful_focus',
        reasonCode: 'ability_used'
      })
    ).resolves.toEqual({ ok: true });
```

- [ ] **Step 2: Run the targeted tests to verify failure**

Run:

```bash
npm test -- tests/character-state/effect-state-service.test.ts tests/engine/tool-registry.test.ts
```

Expected: FAIL because `src/character-state/effect-state-service.ts` does not exist and the registry has no effect handlers.

- [ ] **Step 3: Implement effect apply/remove/evaluate/expire**

Create `src/character-state/effect-state-service.ts`:

```ts
import { randomUUID } from 'node:crypto';
import type { createCharacterEffectRepository } from '../db/repositories/character-effect-repository.js';
import type { EffectDefinition } from './types.js';

type RuntimeDuration =
  | { kind: 'indefinite' }
  | { kind: 'elapsed_time'; unit: string; remaining: number }
  | { kind: 'step_count'; counter: string; remaining: number }
  | { kind: 'until_recovery'; recoveryId: string };

function buildRuntimeDuration(definition: EffectDefinition['duration']): RuntimeDuration {
  switch (definition.kind) {
    case 'indefinite':
      return { kind: 'indefinite' };
    case 'elapsed_time':
      return { kind: 'elapsed_time', unit: definition.unit, remaining: definition.amount };
    case 'step_count':
      return { kind: 'step_count', counter: definition.counter, remaining: definition.amount };
    case 'until_recovery':
      return { kind: 'until_recovery', recoveryId: definition.recoveryId };
  }
}

export function createEffectStateService(input: {
  effectRepo: ReturnType<typeof createCharacterEffectRepository>;
  effectDefinitions: EffectDefinition[];
}) {
  const definitions = new Map(
    input.effectDefinitions.map((definition) => [definition.id, definition] as const)
  );

  function getDefinition(effectId: string) {
    const definition = definitions.get(effectId);
    if (!definition) {
      throw new Error(`Unknown effect definition: ${effectId}`);
    }
    return definition;
  }

  return {
    listCharacterEffects(characterId: string) {
      return input.effectRepo.listActiveByCharacter(characterId);
    },
    applyEffect(inputValue: {
      characterId: string;
      effectId: string;
      reasonCode: string;
      state?: Record<string, unknown>;
    }) {
      const definition = getDefinition(inputValue.effectId);
      const activeEffects = input.effectRepo.listActiveByCharacter(inputValue.characterId);
      const conflicting = definition.exclusiveSlotKey
        ? activeEffects.find((entry) => entry.exclusiveSlotKey === definition.exclusiveSlotKey) ?? null
        : null;

      if (conflicting && definition.exclusiveBehavior === 'reject') {
        throw new Error(`Exclusive slot already occupied: ${definition.exclusiveSlotKey}`);
      }

      if (conflicting && definition.exclusiveBehavior === 'supersede') {
        input.effectRepo.updateStatus({
          id: conflicting.id,
          status: 'superseded',
          endedAt: new Date().toISOString()
        });
      }

      const id = randomUUID();
      input.effectRepo.create({
        id,
        characterId: inputValue.characterId,
        effectId: inputValue.effectId,
        status: 'active',
        visibility: definition.visibility,
        exclusiveSlotKey: definition.exclusiveSlotKey,
        durationJson: JSON.stringify(buildRuntimeDuration(definition.duration)),
        stateJson: JSON.stringify(inputValue.state ?? {}),
        appliedAt: new Date().toISOString()
      });

      return {
        effectStateId: id,
        effectId: inputValue.effectId,
        characterId: inputValue.characterId,
        changeKind: 'applied' as const,
        status: 'active' as const,
        reasonCode: inputValue.reasonCode,
        supersededEffectStateId: conflicting?.id ?? null,
        visibility: definition.visibility
      };
    },
    removeEffect(inputValue: {
      effectStateId: string;
      reasonCode: string;
    }) {
      const existing = input.effectRepo.get(inputValue.effectStateId);
      if (!existing || existing.status !== 'active') {
        throw new Error(`Active effect not found: ${inputValue.effectStateId}`);
      }

      input.effectRepo.updateStatus({
        id: existing.id,
        status: 'removed',
        endedAt: new Date().toISOString()
      });

      return {
        effectStateId: existing.id,
        effectId: existing.effectId,
        characterId: existing.characterId,
        changeKind: 'removed' as const,
        reasonCode: inputValue.reasonCode,
        visibility: existing.visibility
      };
    },
    evaluateEffectExpiry(inputValue: {
      characterId: string;
      context:
        | { kind: 'elapsed_time'; unit: string; amount: number }
        | { kind: 'step_advanced'; counter: string; amount: number }
        | { kind: 'recovery_completed'; recoveryId: string };
    }) {
      const expiringEffectIds: string[] = [];
      const durationUpdates: Array<{ effectStateId: string; duration: RuntimeDuration }> = [];

      for (const effect of input.effectRepo.listActiveByCharacter(inputValue.characterId)) {
        const duration = JSON.parse(effect.durationJson) as RuntimeDuration;

        if (duration.kind === 'step_count' && inputValue.context.kind === 'step_advanced' && duration.counter === inputValue.context.counter) {
          const remaining = duration.remaining - inputValue.context.amount;
          if (remaining <= 0) {
            expiringEffectIds.push(effect.id);
          } else {
            durationUpdates.push({
              effectStateId: effect.id,
              duration: { ...duration, remaining }
            });
          }
        }

        if (duration.kind === 'elapsed_time' && inputValue.context.kind === 'elapsed_time' && duration.unit === inputValue.context.unit) {
          const remaining = duration.remaining - inputValue.context.amount;
          if (remaining <= 0) {
            expiringEffectIds.push(effect.id);
          } else {
            durationUpdates.push({
              effectStateId: effect.id,
              duration: { ...duration, remaining }
            });
          }
        }

        if (duration.kind === 'until_recovery' && inputValue.context.kind === 'recovery_completed' && duration.recoveryId === inputValue.context.recoveryId) {
          expiringEffectIds.push(effect.id);
        }
      }

      return { expiringEffectIds, durationUpdates };
    },
    expireEffects(inputValue: {
      effectStateIds: string[];
      durationUpdates: Array<{ effectStateId: string; duration: RuntimeDuration }>;
      reasonCode: string;
    }) {
      for (const update of inputValue.durationUpdates) {
        input.effectRepo.updateDuration({
          id: update.effectStateId,
          durationJson: JSON.stringify(update.duration)
        });
      }

      for (const effectStateId of inputValue.effectStateIds) {
        const existing = input.effectRepo.get(effectStateId);
        if (!existing || existing.status !== 'active') {
          throw new Error(`Active effect not found: ${effectStateId}`);
        }

        input.effectRepo.updateStatus({
          id: existing.id,
          status: 'expired',
          endedAt: new Date().toISOString()
        });
      }

      return {
        expiredEffectIds: inputValue.effectStateIds,
        durationUpdates: inputValue.durationUpdates,
        reasonCode: inputValue.reasonCode
      };
    }
  };
}
```

Extend `src/db/repositories/character-effect-repository.ts` with:

```ts
    updateStatus(input: {
      id: string;
      status: 'active' | 'expired' | 'removed' | 'superseded';
      endedAt?: string | null;
    }) {
      db.prepare(
        `UPDATE character_effect_states
         SET status = ?,
             ended_at = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(input.status, input.endedAt ?? null, input.id);
    },
    updateDuration(input: {
      id: string;
      durationJson: string;
    }) {
      db.prepare(
        `UPDATE character_effect_states
         SET duration_json = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(input.durationJson, input.id);
    }
```

Add effect handlers to `src/engine/tool-registry.ts`:

```ts
  applyEffect: (input: {
    characterId: string;
    effectId: string;
    reasonCode: string;
    state?: Record<string, unknown>;
  }) => Promise<unknown>;
  removeEffect: (input: {
    effectStateId: string;
    reasonCode: string;
  }) => Promise<unknown>;
  evaluateEffectExpiry: (input: {
    characterId: string;
    context: Record<string, unknown>;
  }) => Promise<unknown>;
  expireEffects: (input: {
    effectStateIds: string[];
    durationUpdates: Array<{ effectStateId: string; duration: Record<string, unknown> }>;
    reasonCode: string;
  }) => Promise<unknown>;
```

- [ ] **Step 4: Run the targeted tests to verify they pass**

Run:

```bash
npm test -- tests/character-state/effect-state-service.test.ts tests/engine/tool-registry.test.ts
```

Expected: PASS

- [ ] **Step 5: Commit**

Run:

```bash
git add src/character-state/effect-state-service.ts src/db/repositories/character-effect-repository.ts src/engine/tool-registry.ts tests/character-state/effect-state-service.test.ts tests/engine/tool-registry.test.ts
git commit -m "feat: add deterministic effect state lifecycle"
```

## Task 6: Add Recovery Validation And Application

**Files:**
- Create: `src/character-state/recovery-service.ts`
- Create: `tests/character-state/recovery-service.test.ts`
- Modify: `tests/engine/tool-registry.test.ts`

- [ ] **Step 1: Write the failing recovery tests**

Create `tests/character-state/recovery-service.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createCharacterResourceRepository } from '../../src/db/repositories/character-resource-repository.js';
import { createCharacterEffectRepository } from '../../src/db/repositories/character-effect-repository.js';
import { createResourceStateService } from '../../src/character-state/resource-state-service.js';
import { createEffectStateService } from '../../src/character-state/effect-state-service.js';
import { createRecoveryService } from '../../src/character-state/recovery-service.js';

function seedService() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const campaignId = campaigns.create({ name: 'Ashfall', playMode: 'solo' });

  characters.upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      identity: { name: 'Nim', archetype: 'Scout' },
      narrative: { origin: 'Road warden camp' },
      mechanics: { core: { focus: 'awareness' } }
    },
    derivedCache: {}
  });

  const resourceRepo = createCharacterResourceRepository(db);
  resourceRepo.upsert({
    characterId: 'pc_1',
    resourceId: 'stamina',
    currentValue: 2,
    maxValue: 6,
    visibility: 'public'
  });

  return createRecoveryService({
    recoveries: [
      {
        id: 'breather',
        requirements: {
          minimumElapsed: { unit: 'minute', amount: 10 },
          interruptionsInvalidate: true
        },
        resourceChanges: [
          { resourceId: 'stamina', mode: 'restore_to_max' }
        ],
        effectChanges: []
      }
    ],
    resourceService: createResourceStateService({
      resourceRepo,
      resourceDefinitions: [
        {
          id: 'stamina',
          visibility: 'public',
          initialValue: { kind: 'fixed', value: 6 },
          maxValue: { kind: 'fixed', value: 6 }
        }
      ]
    }),
    effectService: createEffectStateService({
      effectRepo: createCharacterEffectRepository(db),
      effectDefinitions: []
    })
  });
}

describe('createRecoveryService', () => {
  it('applies a valid recovery and restores resources atomically', () => {
    const service = seedService();

    expect(
      service.applyRecovery({
        characterId: 'pc_1',
        recoveryId: 'breather',
        context: {
          elapsed: { unit: 'minute', amount: 10 },
          interrupted: false
        },
        reasonCode: 'downtime'
      })
    ).toMatchObject({
      characterId: 'pc_1',
      recoveryId: 'breather',
      resourceChanges: [
        expect.objectContaining({
          resourceId: 'stamina',
          changeKind: 'restored'
        })
      ]
    });
  });

  it('rejects recovery when elapsed time is insufficient', () => {
    const service = seedService();

    expect(() =>
      service.applyRecovery({
        characterId: 'pc_1',
        recoveryId: 'breather',
        context: {
          elapsed: { unit: 'minute', amount: 5 },
          interrupted: false
        },
        reasonCode: 'too_short'
      })
    ).toThrowError(/minimum elapsed/i);
  });
});
```

- [ ] **Step 2: Run the targeted tests to verify failure**

Run:

```bash
npm test -- tests/character-state/recovery-service.test.ts tests/engine/tool-registry.test.ts
```

Expected: FAIL because `src/character-state/recovery-service.ts` does not exist and the registry lacks `apply_recovery`.

- [ ] **Step 3: Implement recovery validation and application**

Create `src/character-state/recovery-service.ts`:

```ts
import type { RecoveryDefinition } from './types.js';
import type { createResourceStateService } from './resource-state-service.js';
import type { createEffectStateService } from './effect-state-service.js';

export function createRecoveryService(input: {
  recoveries: RecoveryDefinition[];
  resourceService: ReturnType<typeof createResourceStateService>;
  effectService: ReturnType<typeof createEffectStateService>;
}) {
  const recoveryMap = new Map(
    input.recoveries.map((recovery) => [recovery.id, recovery] as const)
  );

  return {
    applyRecovery(inputValue: {
      characterId: string;
      recoveryId: string;
      context: {
        elapsed: { unit: string; amount: number };
        interrupted: boolean;
      };
      reasonCode: string;
    }) {
      const recovery = recoveryMap.get(inputValue.recoveryId);
      if (!recovery) {
        throw new Error(`Unknown recovery definition: ${inputValue.recoveryId}`);
      }

      if (recovery.requirements.minimumElapsed.unit !== inputValue.context.elapsed.unit) {
        throw new Error(`Recovery unit mismatch for ${inputValue.recoveryId}`);
      }
      if (inputValue.context.elapsed.amount < recovery.requirements.minimumElapsed.amount) {
        throw new Error(`Recovery minimum elapsed time not met for ${inputValue.recoveryId}`);
      }
      if (recovery.requirements.interruptionsInvalidate && inputValue.context.interrupted) {
        throw new Error(`Recovery interrupted: ${inputValue.recoveryId}`);
      }

      const resourceChanges = recovery.resourceChanges.map((change) => {
        switch (change.mode) {
          case 'restore_to_max': {
            const existing = input.resourceService
              .listCharacterResources(inputValue.characterId)
              .find((entry) => entry.resourceId === change.resourceId);

            if (!existing) {
              throw new Error(`Runtime resource not found: ${change.resourceId}`);
            }

            return input.resourceService.restoreResource({
              characterId: inputValue.characterId,
              resourceId: change.resourceId,
              amount: existing.maxValue - existing.currentValue,
              reasonCode: inputValue.reasonCode
            });
          }
          case 'restore_by_amount':
            return input.resourceService.restoreResource({
              characterId: inputValue.characterId,
              resourceId: change.resourceId,
              amount: change.amount ?? 0,
              reasonCode: inputValue.reasonCode
            });
          case 'set_to_value':
            return input.resourceService.setResourceValue({
              characterId: inputValue.characterId,
              resourceId: change.resourceId,
              value: change.value ?? 0,
              reasonCode: inputValue.reasonCode
            });
        }
      });

      const effectChanges = recovery.effectChanges.flatMap((change) =>
        input.effectService
          .listCharacterEffects(inputValue.characterId)
          .filter((entry) => entry.effectId === change.effectId)
          .map((entry) =>
            input.effectService.removeEffect({
              effectStateId: entry.id,
              reasonCode: inputValue.reasonCode
            })
          )
      );

      return {
        characterId: inputValue.characterId,
        recoveryId: inputValue.recoveryId,
        reasonCode: inputValue.reasonCode,
        resourceChanges,
        effectChanges
      };
    }
  };
}
```

Add `applyRecovery` support to `src/engine/tool-registry.ts`:

```ts
  applyRecovery: (input: {
    characterId: string;
    recoveryId: string;
    context: Record<string, unknown>;
    reasonCode: string;
  }) => Promise<unknown>;
```

And:

```ts
        case 'apply_recovery':
          return deps.applyRecovery({
            characterId: String(input.characterId),
            recoveryId: String(input.recoveryId),
            context: input.context as Record<string, unknown>,
            reasonCode: String(input.reasonCode)
          });
```

- [ ] **Step 4: Run the targeted tests to verify they pass**

Run:

```bash
npm test -- tests/character-state/recovery-service.test.ts tests/engine/tool-registry.test.ts
```

Expected: PASS

- [ ] **Step 5: Commit**

Run:

```bash
git add src/character-state/recovery-service.ts src/engine/tool-registry.ts tests/character-state/recovery-service.test.ts tests/engine/tool-registry.test.ts
git commit -m "feat: add deterministic recovery validation"
```

## Task 7: Wire Runtime Services Through Bootstrap, Persistent Registry, MCP, And Event Log

**Files:**
- Modify: `src/app/bootstrap.ts`
- Modify: `src/engine/persistent-tool-registry.ts`
- Modify: `src/mcp/server.ts`
- Modify: `tests/mcp/server.test.ts`
- Modify: `tests/app/live-session.test.ts`

- [ ] **Step 1: Write the failing integration tests**

Add to `tests/app/live-session.test.ts`:

```ts
import { fileURLToPath } from 'node:url';
import { createCharacterResourceRepository } from '../../src/db/repositories/character-resource-repository.js';
import { createPersistentToolRegistry } from '../../src/engine/persistent-tool-registry.js';

  it('reloads static YAML without refilling runtime resources', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async () => 'ok'
      }
    );

    await session.handleInput('/character import apprentice-scout');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const resources = createCharacterResourceRepository(db);
    const characters = createCharacterRepository(db);
    const importedId = characters.listByCampaign('default-campaign')[0]?.id;

    if (!importedId) {
      throw new Error('Expected an imported character');
    }

    resources.upsert({
      characterId: importedId,
      resourceId: 'stamina',
      currentValue: 2,
      maxValue: 6,
      visibility: 'public'
    });

    await session.handleInput('/character export');
    await session.handleInput('/character reload');

    expect(resources.get(importedId, 'stamina')).toEqual(
      expect.objectContaining({
        currentValue: 2,
        maxValue: 6
      })
    );
  });

  it('persists hidden state changes into /audit through the event log', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async () => 'ok'
      }
    );

    await session.handleInput('/character import apprentice-scout');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const characters = createCharacterRepository(db);
    const importedId = characters.listByCampaign('default-campaign')[0]?.id;

    if (!importedId) {
      throw new Error('Expected an imported character');
    }

    const registry = createPersistentToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: fileURLToPath(new URL('../../systems/', import.meta.url)),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.sessionId
    });

    await registry.execute('apply_effect', {
      characterId: importedId,
      effectId: 'watchful_focus',
      reasonCode: 'ability_used'
    });

    const result = await session.handleInput('/audit');
    expect(result.output).toContain('"kind": "effect_state_changed"');
  });
```

Update `tests/mcp/server.test.ts` to cover new schemas:

```ts
  it('accepts resource and effect mutation outputs', () => {
    expect(
      runtimeStateEnvelopeSchema.parse({
        characterId: 'pc_1',
        resources: [],
        effects: []
      })
    ).toEqual({
      characterId: 'pc_1',
      resources: [],
      effects: []
    });
  });
```

- [ ] **Step 2: Run the targeted integration tests to verify failure**

Run:

```bash
npm test -- tests/app/live-session.test.ts tests/mcp/server.test.ts
```

Expected:

- live-session tests FAIL because bootstrap and persistent registry do not construct the new services
- MCP schema test FAIL because the new schemas do not exist

- [ ] **Step 3: Wire the services and event logging through bootstrap, persistent registry, and MCP**

Modify `src/mcp/server.ts` to add schemas and tool registrations:

```ts
export const runtimeResourceStateSchema = z.object({
  characterId: z.string().min(1),
  resourceId: z.string().min(1),
  currentValue: z.number().int(),
  maxValue: z.number().int(),
  visibility: z.enum(['public', 'gm_hidden', 'owner_audit', 'reveal_later'])
});

export const runtimeEffectStateSchema = z.object({
  id: z.string().min(1),
  characterId: z.string().min(1),
  effectId: z.string().min(1),
  status: z.enum(['active', 'expired', 'removed', 'superseded']),
  visibility: z.enum(['public', 'gm_hidden', 'owner_audit', 'reveal_later']),
  exclusiveSlotKey: z.string().min(1).optional(),
  durationJson: z.string(),
  stateJson: z.string()
});

export const runtimeStateEnvelopeSchema = z.object({
  characterId: z.string().min(1),
  resources: z.array(runtimeResourceStateSchema),
  effects: z.array(runtimeEffectStateSchema)
});
```

Register the new tools:

```ts
  server.registerTool(
    'get_character_runtime_state',
    {
      description: 'Return live runtime resources and active effects for one character.',
      inputSchema: {
        characterId: z.string().min(1)
      },
      outputSchema: runtimeStateEnvelopeSchema.shape
    },
    async ({ characterId }) =>
      buildReply(
        (await registry.execute('get_character_runtime_state', { characterId })) as z.infer<
          typeof runtimeStateEnvelopeSchema
        >
      )
  );
```

Add explicit registrations for the remaining tools with these exact names and output shapes:

```ts
  server.registerTool(
    'spend_resource',
    {
      description: 'Spend a live runtime resource from a character.',
      inputSchema: {
        characterId: z.string().min(1),
        resourceId: z.string().min(1),
        amount: z.number().int().min(1),
        reasonCode: z.string().min(1)
      },
      outputSchema: {
        characterId: z.string().min(1),
        resourceId: z.string().min(1),
        changeKind: z.literal('spent'),
        before: z.object({ currentValue: z.number().int(), maxValue: z.number().int() }),
        after: z.object({ currentValue: z.number().int(), maxValue: z.number().int() }),
        reasonCode: z.string().min(1)
      }
    },
    async ({ characterId, resourceId, amount, reasonCode }) =>
      buildReply(
        (await registry.execute('spend_resource', {
          characterId,
          resourceId,
          amount,
          reasonCode
        })) as Record<string, unknown>
      )
  );
```

Add these remaining registrations explicitly:

- `restore_resource`
  - input: `characterId`, `resourceId`, `amount`, `reasonCode`
  - output: same envelope shape as `spend_resource`, but `changeKind: 'restored'`
- `set_resource_value`
  - input: `characterId`, `resourceId`, `value`, `reasonCode`
  - output: same envelope shape as `spend_resource`, but `changeKind: 'set'`
- `apply_effect`
  - input: `characterId`, `effectId`, `reasonCode`, optional `state`
  - output: `effectStateId`, `effectId`, `characterId`, `changeKind`, `status`, `reasonCode`, optional `supersededEffectStateId`
- `remove_effect`
  - input: `effectStateId`, `reasonCode`
  - output: `effectStateId`, `effectId`, `characterId`, `changeKind`, `reasonCode`
- `evaluate_effect_expiry`
  - input: `characterId`, `context`
  - output: `expiringEffectIds`, `durationUpdates`
- `expire_effects`
  - input: `effectStateIds`, `durationUpdates`, `reasonCode`
  - output: `expiredEffectIds`, `durationUpdates`, `reasonCode`
- `apply_recovery`
  - input: `characterId`, `recoveryId`, `context`, `reasonCode`
  - output: `characterId`, `recoveryId`, `resourceChanges`, `effectChanges`, `reasonCode`

In `src/app/bootstrap.ts`, build the new repos and services after `characters`:

```ts
  const resourceStates = createCharacterResourceRepository(db);
  const effectStates = createCharacterEffectRepository(db);
  const projectionService = createCharacterStateProjectionService({
    resourceRepo: resourceStates,
    effectRepo: effectStates,
    resources: initialResources.system.resources,
    effects: initialResources.system.effects
  });
  const resourceStateService = createResourceStateService({
    resourceRepo: resourceStates,
    resourceDefinitions: initialResources.system.resources.resources
  });
  const effectStateService = createEffectStateService({
    effectRepo: effectStates,
    effectDefinitions: initialResources.system.effects.effects
  });
  const recoveryService = createRecoveryService({
    recoveries: initialResources.system.resources.recoveries,
    resourceService: resourceStateService,
    effectService: effectStateService
  });
```

Pass `projectionService` into `createCharacterService(...)`.

When logging projection and state changes, append structured events, for example:

```ts
      const result = resourceStateService.spendResource(input);
      eventLog.append(
        sessionId,
        'resource_state_changed',
        {
          characterId: result.characterId,
          resourceId: result.resourceId,
          changeKind: result.changeKind,
          before: result.before,
          after: result.after,
          reasonCode: result.reasonCode,
          source: 'mechanic'
        },
        result.visibility === 'public' ? 'public' : 'gm_hidden'
      );
      return result;
```

Add a shared runtime-state read handler:

```ts
    getCharacterRuntimeState: async ({ characterId }) => ({
      characterId,
      resources: resourceStateService.listCharacterResources(characterId),
      effects: effectStateService.listCharacterEffects(characterId)
    }),
```

Also append `character_state_reconciled` when character create/import/reload returns a reconciliation summary.

Mirror the same construction and event logging in `src/engine/persistent-tool-registry.ts`.

- [ ] **Step 4: Run the targeted integration tests to verify they pass**

Run:

```bash
npm test -- tests/app/live-session.test.ts tests/mcp/server.test.ts
```

Expected: PASS

- [ ] **Step 5: Commit**

Run:

```bash
git add src/app/bootstrap.ts src/engine/persistent-tool-registry.ts src/mcp/server.ts tests/mcp/server.test.ts tests/app/live-session.test.ts
git commit -m "feat: wire resource and effect runtime services into live session"
```

## Task 8: Update Docs And Run Full Verification

**Files:**
- Modify: `docs/current-state.md`
- Modify: `docs/platform-readiness-epics.md`

- [ ] **Step 1: Write the doc updates**

Update `docs/current-state.md` summary and capabilities to include Epic 4. Replace the limitation bullets with:

```md
The platform can now also:

- project live resource state into dedicated runtime tables
- store and mutate ongoing effects and conditions durably
- evaluate expiry from explicit progression context
- validate and apply module-defined recoveries
```

Update `docs/platform-readiness-epics.md` to correct the stale status:

```md
## Epic 4: Resource, Effect, And Recovery Engine

Status: done
```

Also add a short note near the top:

```md
Note: Epic 1, Epic 2, Epic 3, and the policy/audit work were implemented after the original draft of this document. Status labels below now reflect the current codebase rather than the original planning snapshot.
```

- [ ] **Step 2: Run focused doc-adjacent regression tests**

Run:

```bash
npm test -- tests/characters/service.test.ts tests/modules/module-loader.test.ts tests/app/live-session.test.ts
```

Expected: PASS

- [ ] **Step 3: Run full verification**

Run:

```bash
npm run check
./node_modules/.bin/vitest run --exclude '.worktrees/**'
```

Expected:

- `npm run check` exits `0`
- Vitest exits `0`

- [ ] **Step 4: Commit**

Run:

```bash
git add docs/current-state.md docs/platform-readiness-epics.md
git commit -m "docs: update platform readiness after epic 4"
```

- [ ] **Step 5: Create the final implementation commit if the branch is otherwise clean**

Run:

```bash
git status --short
```

Expected:

- no unexpected modified files

If clean, create the final squashless feature commit sequence summary in the PR or handoff notes. Do not amend earlier commits unless explicitly requested.
