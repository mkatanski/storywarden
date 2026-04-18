# Codex DM Character Runtime Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a system-agnostic character runtime with module-owned sheets, YAML import/export, copy-on-import library templates, and prompt-assisted step-by-step character creation.

**Architecture:** Keep `SQLite` as the canonical runtime store and introduce a dedicated `src/characters/` subsystem for validation, mappings, file import/export, and creation drafts. Extend the existing system module contract with character mappings and creation metadata, expose deterministic character tools through the MCP bridge, and replace the old HP/level summary rows with generic character summaries derived from module-owned sheets.

**Tech Stack:** TypeScript, Node.js 22, `@openai/codex-sdk`, `@modelcontextprotocol/sdk`, `better-sqlite3`, SQLite, `yaml`, `zod`, `ajv`, `vitest`, `tsx`

---

## Scope Check

This plan implements `Epic 1: Character Runtime And Sheet Model` from the approved spec.

It intentionally includes:

- minimal stable runtime character envelope
- module-owned `moduleSheet`
- module manifest mappings for display and summaries
- JSON Schema validation using YAML-authored schemas
- character repository and migration
- copy-on-import library templates
- explicit YAML export/reload
- prompt-assisted creation drafts with step-by-step validation
- MCP tools and slash commands for character workflows

It intentionally stops before:

- generic check/save/attack resolution
- advantage/passive/no-roll semantics
- combat/time engine
- D&D content authoring

## File Map

### Dependencies and docs

- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `README.md`

### Module contract and fixtures

- Modify: `src/modules/types.ts`
- Modify: `src/modules/module-loader.ts`
- Modify: `systems/example-fantasy/0.2.0/module.yaml`
- Modify: `systems/example-fantasy/0.2.0/schema/character.yaml`
- Create: `systems/example-fantasy/0.2.0/creation/character.yaml`
- Create: `characters/library/example-fantasy/apprentice-scout.yaml`

### Character runtime core

- Create: `src/characters/types.ts`
- Create: `src/characters/json-pointer.ts`
- Create: `src/characters/schema-validator.ts`
- Create: `src/characters/files.ts`
- Create: `src/characters/service.ts`
- Create: `src/characters/creation-types.ts`
- Create: `src/characters/creation-service.ts`

### Database and repositories

- Create: `src/db/migrations/0005_character_runtime.sql`
- Create: `src/db/repositories/character-repository.ts`
- Modify: `src/db/repositories/session-repository.ts`
- Modify: `src/core/types.ts`

### Runtime integration

- Modify: `src/app/bootstrap.ts`
- Modify: `src/gm/codex-gm.ts`
- Modify: `src/engine/tool-registry.ts`
- Modify: `src/engine/persistent-tool-registry.ts`
- Modify: `src/mcp/server.ts`
- Modify: `src/memory/context-packet.ts`
- Modify: `src/session/support.ts`
- Modify: `src/terminal/commands.ts`

### Tests

- Create: `tests/characters/json-pointer.test.ts`
- Create: `tests/characters/schema-validator.test.ts`
- Create: `tests/characters/service.test.ts`
- Create: `tests/characters/creation-service.test.ts`
- Modify: `tests/modules/module-loader.test.ts`
- Modify: `tests/db/game-db.test.ts`
- Modify: `tests/engine/tool-registry.test.ts`
- Modify: `tests/memory/context-packet.test.ts`
- Modify: `tests/app/live-session.test.ts`

## Task 1: Extend The Module Contract For Character Runtime

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `src/modules/types.ts`
- Modify: `src/modules/module-loader.ts`
- Modify: `systems/example-fantasy/0.2.0/module.yaml`
- Modify: `systems/example-fantasy/0.2.0/schema/character.yaml`
- Create: `systems/example-fantasy/0.2.0/creation/character.yaml`
- Create: `characters/library/example-fantasy/apprentice-scout.yaml`
- Test: `tests/modules/module-loader.test.ts`

- [ ] **Step 1: Add JSON Schema validation support**

Update `package.json`:

```json
{
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.29.0",
    "@openai/codex-sdk": "^0.121.0",
    "ajv": "^8.17.1",
    "better-sqlite3": "^11.8.0",
    "yaml": "^2.8.1",
    "zod": "^4.1.0"
  }
}
```

Run:

```bash
npm install
```

Expected: install completes and `ajv` appears in `package-lock.json`.

- [ ] **Step 2: Write the failing module-loader test for character mappings and creation metadata**

Add this test to `tests/modules/module-loader.test.ts`:

```ts
  it('loads character schema mappings and creation metadata', () => {
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );

    expect(system.character).toEqual({
      schemaPath: expect.stringContaining('schema/character.yaml'),
      creationPath: expect.stringContaining('creation/character.yaml'),
      mappings: {
        displayName: '/identity/name',
        summary: ['/identity/archetype', '/narrative/origin'],
        primaryTraits: ['/mechanics/core'],
        resourcePaths: {
          stamina: '/resources/stamina'
        }
      }
    });
  });
```

- [ ] **Step 3: Run the targeted test to confirm failure**

Run:

```bash
npm test -- tests/modules/module-loader.test.ts
```

Expected: FAIL because `system.character` is missing from the loaded module result.

- [ ] **Step 4: Extend the manifest schema, loader, and example module fixture**

Update `src/modules/types.ts` to add a character contract:

```ts
const characterMappingsSchema = z.object({
  displayName: z.string().min(1),
  summary: z.array(z.string().min(1)).default([]),
  primaryTraits: z.array(z.string().min(1)).default([]),
  resourcePaths: z.record(z.string().min(1)).default({})
}).strict();

const characterContractSchema = z.object({
  creation: z.string().min(1),
  mappings: characterMappingsSchema
}).strict();
```

Then extend the manifest schemas:

```ts
character: characterContractSchema
```

Update `src/modules/module-loader.ts` to resolve the new paths and return them:

```ts
  const characterSchemaPath = assertReadableModulePath(
    rootDir,
    manifest.schema.character,
    'file',
    'schema.character'
  );
  const creationPath = assertReadableModulePath(
    rootDir,
    manifest.character.creation,
    'file',
    'character.creation'
  );

  return {
    ...manifest,
    rootDir,
    promptsRoot,
    rules,
    character: {
      schemaPath: characterSchemaPath,
      creationPath,
      mappings: manifest.character.mappings
    }
  };
```

Update `systems/example-fantasy/0.2.0/module.yaml`:

```yaml
id: example-fantasy
version: 0.2.0
displayName: Example Fantasy
engineVersion: 1
defaultLocale: en
supportedLocales:
  - en
  - pl
schema:
  character: schema/character.yaml
  resources: schema/resources.yaml
  effects: schema/effects.yaml
character:
  creation: creation/character.yaml
  mappings:
    displayName: /identity/name
    summary:
      - /identity/archetype
      - /narrative/origin
    primaryTraits:
      - /mechanics/core
    resourcePaths:
      stamina: /resources/stamina
rules:
  - rules/ability_checks.yaml
  - rules/initiative.yaml
prompts:
  root: prompts
extensions:
  mode: declarative
```

Update `systems/example-fantasy/0.2.0/schema/character.yaml`:

```yaml
type: object
required:
  - identity
  - narrative
  - mechanics
  - resources
properties:
  identity:
    type: object
    required:
      - name
      - archetype
    properties:
      name:
        type: string
        minLength: 1
      archetype:
        type: string
        minLength: 1
  narrative:
    type: object
    required:
      - origin
    properties:
      origin:
        type: string
        minLength: 1
      backstory:
        type: string
      goals:
        type: array
        items:
          type: string
  mechanics:
    type: object
    required:
      - core
    properties:
      core:
        type: object
        additionalProperties: true
  resources:
    type: object
    required:
      - stamina
    properties:
      stamina:
        type: object
        required:
          - current
          - max
        properties:
          current:
            type: integer
          max:
            type: integer
```

Create `systems/example-fantasy/0.2.0/creation/character.yaml`:

```yaml
type: prompt_assisted
steps:
  - id: archetype
    prompt: Ask the player what kind of wanderer or hero they want to be.
    target: /identity/archetype
    options:
      - id: scout
        label: Scout
        apply:
          - op: set
            path: /identity/archetype
            value: Scout
          - op: set
            path: /mechanics/core/focus
            value: awareness
      - id: hedge-mage
        label: Hedge Mage
        apply:
          - op: set
            path: /identity/archetype
            value: Hedge Mage
          - op: set
            path: /mechanics/core/focus
            value: lore
  - id: origin
    prompt: Ask where the character learned their craft.
    target: /narrative/origin
```

Create `characters/library/example-fantasy/apprentice-scout.yaml`:

```yaml
id: apprentice-scout
identity:
  name: Tamsin Vale
  archetype: Scout
narrative:
  origin: Border watch apprentice
  backstory: >
    Tamsin spent two winters learning trail marks and fieldcraft on the old northern road.
mechanics:
  core:
    focus: awareness
resources:
  stamina:
    current: 6
    max: 6
```

- [ ] **Step 5: Run the targeted loader test and commit**

Run:

```bash
npm test -- tests/modules/module-loader.test.ts
```

Expected: PASS

Commit:

```bash
git add package.json package-lock.json src/modules/types.ts src/modules/module-loader.ts systems/example-fantasy/0.2.0 characters/library/example-fantasy/apprentice-scout.yaml tests/modules/module-loader.test.ts
git commit -m "feat: extend system modules for character runtime"
```

## Task 2: Add Runtime Character Storage And Repository Boundaries

**Files:**
- Create: `src/db/migrations/0005_character_runtime.sql`
- Create: `src/db/repositories/character-repository.ts`
- Modify: `src/core/types.ts`
- Modify: `src/db/repositories/session-repository.ts`
- Test: `tests/db/game-db.test.ts`

- [ ] **Step 1: Write the failing repository test for runtime characters**

Add this test to `tests/db/game-db.test.ts`:

```ts
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';

  it('stores runtime characters with module-owned sheets and derived cache', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const characters = createCharacterRepository(db);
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
        identity: { name: 'Nim', archetype: 'Scout' },
        narrative: { origin: 'Road warden camp' },
        mechanics: { core: { focus: 'awareness' } },
        resources: { stamina: { current: 6, max: 6 } }
      },
      derivedCache: {
        summary: ['Scout', 'Road warden camp']
      }
    });

    expect(characters.get('pc_1')).toEqual(
      expect.objectContaining({
        campaignId,
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0',
        kind: 'player',
        sheetVersion: 1,
        moduleSheet: expect.objectContaining({
          identity: expect.objectContaining({ name: 'Nim' })
        }),
        derivedCache: {
          summary: ['Scout', 'Road warden camp']
        }
      })
    );
  });
```

- [ ] **Step 2: Run the targeted DB test to confirm failure**

Run:

```bash
npm test -- tests/db/game-db.test.ts
```

Expected: FAIL because `createCharacterRepository` and the new runtime table do not exist.

- [ ] **Step 3: Add the migration, repository, and generic summary type**

Create `src/db/migrations/0005_character_runtime.sql`:

```sql
CREATE TABLE IF NOT EXISTS runtime_characters (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  system_module_id TEXT NOT NULL,
  system_module_version TEXT NOT NULL,
  kind TEXT NOT NULL,
  sheet_version INTEGER NOT NULL,
  source_library_id TEXT,
  module_sheet_json TEXT NOT NULL,
  derived_cache_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS runtime_characters_campaign_id_idx
  ON runtime_characters(campaign_id);
```

Update `src/core/types.ts` to replace the old summary shape:

```ts
export type CharacterSummary = {
  id: string;
  kind: string;
  displayName: string;
  summary: string[];
  sourceLibraryId?: string;
};
```

Create `src/db/repositories/character-repository.ts`:

```ts
import type { GameDb } from '../database.js';

export function createCharacterRepository(db: GameDb) {
  return {
    upsert(input: {
      id: string;
      campaignId: string;
      systemModuleId: string;
      systemModuleVersion: string;
      kind: string;
      sheetVersion: number;
      sourceLibraryId?: string;
      moduleSheet: Record<string, unknown>;
      derivedCache?: Record<string, unknown>;
    }) {
      db.prepare(`
        INSERT INTO runtime_characters (
          id,
          campaign_id,
          system_module_id,
          system_module_version,
          kind,
          sheet_version,
          source_library_id,
          module_sheet_json,
          derived_cache_json
        ) VALUES (
          @id,
          @campaignId,
          @systemModuleId,
          @systemModuleVersion,
          @kind,
          @sheetVersion,
          @sourceLibraryId,
          @moduleSheetJson,
          @derivedCacheJson
        )
        ON CONFLICT(id) DO UPDATE SET
          campaign_id = excluded.campaign_id,
          system_module_id = excluded.system_module_id,
          system_module_version = excluded.system_module_version,
          kind = excluded.kind,
          sheet_version = excluded.sheet_version,
          source_library_id = excluded.source_library_id,
          module_sheet_json = excluded.module_sheet_json,
          derived_cache_json = excluded.derived_cache_json,
          updated_at = CURRENT_TIMESTAMP
      `).run({
        ...input,
        sourceLibraryId: input.sourceLibraryId ?? null,
        moduleSheetJson: JSON.stringify(input.moduleSheet),
        derivedCacheJson: JSON.stringify(input.derivedCache ?? {})
      });
    },
    get(id: string) {
      const row = db.prepare(`
        SELECT
          id,
          campaign_id AS campaignId,
          system_module_id AS systemModuleId,
          system_module_version AS systemModuleVersion,
          kind,
          sheet_version AS sheetVersion,
          source_library_id AS sourceLibraryId,
          module_sheet_json AS moduleSheetJson,
          derived_cache_json AS derivedCacheJson
        FROM runtime_characters
        WHERE id = ?
      `).get(id) as
        | {
            id: string;
            campaignId: string;
            systemModuleId: string;
            systemModuleVersion: string;
            kind: string;
            sheetVersion: number;
            sourceLibraryId: string | null;
            moduleSheetJson: string;
            derivedCacheJson: string;
          }
        | undefined;

      if (!row) {
        return null;
      }

      return {
        ...row,
        sourceLibraryId: row.sourceLibraryId ?? undefined,
        moduleSheet: JSON.parse(row.moduleSheetJson),
        derivedCache: JSON.parse(row.derivedCacheJson)
      };
    },
    listByCampaign(campaignId: string) {
      return db.prepare(`
        SELECT id
        FROM runtime_characters
        WHERE campaign_id = ?
        ORDER BY created_at, id
      `).all(campaignId) as Array<{ id: string }>;
    }
  };
}
```

Update `src/db/repositories/session-repository.ts` to remove character writes and leave only session/scene methods:

```ts
// delete upsertCharacter and listCharacterSummaries from this repository
```

- [ ] **Step 4: Run the DB test to verify the new table and repository**

Run:

```bash
npm test -- tests/db/game-db.test.ts
```

Expected: PASS

- [ ] **Step 5: Commit the storage boundary**

```bash
git add src/db/migrations/0005_character_runtime.sql src/db/repositories/character-repository.ts src/db/repositories/session-repository.ts src/core/types.ts tests/db/game-db.test.ts
git commit -m "feat: add runtime character repository"
```

## Task 3: Add Schema Validation, JSON Pointer Resolution, And YAML File Helpers

**Files:**
- Create: `src/characters/types.ts`
- Create: `src/characters/json-pointer.ts`
- Create: `src/characters/schema-validator.ts`
- Create: `src/characters/files.ts`
- Create: `tests/characters/json-pointer.test.ts`
- Create: `tests/characters/schema-validator.test.ts`

- [ ] **Step 1: Write the failing JSON Pointer and schema validator tests**

Create `tests/characters/json-pointer.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { getPointer, setPointer } from '../../src/characters/json-pointer.js';

describe('json-pointer helpers', () => {
  it('reads and writes nested values using JSON Pointer paths', () => {
    const sheet = {
      identity: { name: 'Nim' },
      narrative: { origin: 'Road camp' }
    };

    expect(getPointer(sheet, '/identity/name')).toBe('Nim');

    const next = setPointer(sheet, '/mechanics/core/focus', 'awareness');

    expect(getPointer(next, '/mechanics/core/focus')).toBe('awareness');
    expect(sheet).not.toBe(next);
  });
});
```

Create `tests/characters/schema-validator.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createCharacterSchemaValidator } from '../../src/characters/schema-validator.js';
import { loadSystemModule } from '../../src/modules/module-loader.js';

describe('createCharacterSchemaValidator', () => {
  it('accepts a valid module-owned sheet and rejects an invalid one', () => {
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );
    const validator = createCharacterSchemaValidator(system.character.schemaPath);

    expect(() =>
      validator.validate({
        identity: { name: 'Nim', archetype: 'Scout' },
        narrative: { origin: 'Road camp' },
        mechanics: { core: { focus: 'awareness' } },
        resources: { stamina: { current: 6, max: 6 } }
      })
    ).not.toThrow();

    expect(() =>
      validator.validate({
        identity: { name: '' },
        narrative: {},
        mechanics: {},
        resources: {}
      })
    ).toThrowError(/character sheet validation failed/i);
  });
});
```

- [ ] **Step 2: Run the targeted tests to confirm failure**

Run:

```bash
npm test -- tests/characters/json-pointer.test.ts tests/characters/schema-validator.test.ts
```

Expected: FAIL because the helper and validator files do not exist.

- [ ] **Step 3: Implement reusable helpers**

Create `src/characters/types.ts`:

```ts
import { z } from 'zod';

export const runtimeCharacterSchema = z.object({
  id: z.string().min(1),
  campaignId: z.string().min(1),
  systemModuleId: z.string().min(1),
  systemModuleVersion: z.string().min(1),
  kind: z.string().min(1),
  sheetVersion: z.number().int().min(1),
  sourceLibraryId: z.string().min(1).optional(),
  moduleSheet: z.record(z.string(), z.unknown()),
  derivedCache: z.record(z.string(), z.unknown()).default({})
});

export type RuntimeCharacter = z.infer<typeof runtimeCharacterSchema>;
```

Create `src/characters/json-pointer.ts`:

```ts
function decodeSegment(segment: string) {
  return segment.replace(/~1/g, '/').replace(/~0/g, '~');
}

function segments(pointer: string) {
  if (pointer === '') {
    return [];
  }
  if (!pointer.startsWith('/')) {
    throw new Error(`Invalid JSON Pointer: ${pointer}`);
  }
  return pointer.split('/').slice(1).map(decodeSegment);
}

export function getPointer(value: unknown, pointer: string): unknown {
  return segments(pointer).reduce<unknown>((current, segment) => {
    if (typeof current !== 'object' || current === null || !(segment in current)) {
      return undefined;
    }
    return (current as Record<string, unknown>)[segment];
  }, value);
}

export function setPointer<T>(value: T, pointer: string, nextValue: unknown): T {
  const parts = segments(pointer);
  const root = structuredClone(value) as Record<string, unknown>;
  let current = root;

  for (let index = 0; index < parts.length - 1; index += 1) {
    const segment = parts[index];
    const child = current[segment];
    if (typeof child !== 'object' || child === null) {
      current[segment] = {};
    }
    current = current[segment] as Record<string, unknown>;
  }

  if (parts.length === 0) {
    return nextValue as T;
  }

  current[parts.at(-1)!] = nextValue;
  return root as T;
}
```

Create `src/characters/schema-validator.ts`:

```ts
import fs from 'node:fs';
import YAML from 'yaml';
import Ajv from 'ajv';

export function createCharacterSchemaValidator(schemaPath: string) {
  const ajv = new Ajv({
    allErrors: true,
    strict: true
  });
  const schema = YAML.parse(fs.readFileSync(schemaPath, 'utf8'));
  const validate = ajv.compile(schema);

  return {
    validate(sheet: unknown) {
      if (validate(sheet)) {
        return sheet;
      }

      const details = (validate.errors ?? [])
        .map((error) => `${error.instancePath || '/'} ${error.message ?? 'invalid'}`)
        .join('; ');

      throw new Error(`Character sheet validation failed: ${details}`);
    }
  };
}
```

Create `src/characters/files.ts`:

```ts
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { assertSafePathSegment } from '../filesystem/path-segment.js';

export function buildLibraryCharacterPath(root: string, systemModuleId: string, templateId: string) {
  return path.join(
    root,
    'characters',
    'library',
    assertSafePathSegment(systemModuleId, 'systemModuleId'),
    `${assertSafePathSegment(templateId, 'templateId')}.yaml`
  );
}

export function buildCampaignCharacterPath(root: string, campaignId: string, characterId: string) {
  return path.join(
    root,
    'campaigns',
    assertSafePathSegment(campaignId, 'campaignId'),
    'characters',
    `${assertSafePathSegment(characterId, 'characterId')}.yaml`
  );
}

export function readYamlFile(filePath: string) {
  return YAML.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>;
}

export function writeYamlFile(filePath: string, value: unknown) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${YAML.stringify(value)}`, 'utf8');
}
```

- [ ] **Step 4: Run the targeted tests**

Run:

```bash
npm test -- tests/characters/json-pointer.test.ts tests/characters/schema-validator.test.ts
```

Expected: PASS

- [ ] **Step 5: Commit the helper layer**

```bash
git add src/characters/types.ts src/characters/json-pointer.ts src/characters/schema-validator.ts src/characters/files.ts tests/characters/json-pointer.test.ts tests/characters/schema-validator.test.ts
git commit -m "feat: add character validation helpers"
```

## Task 4: Build The Character Service For CRUD, Summary, Import, Export, And Reload

**Files:**
- Create: `src/characters/service.ts`
- Modify: `src/db/repositories/character-repository.ts`
- Modify: `src/memory/context-packet.ts`
- Modify: `src/session/support.ts`
- Create: `tests/characters/service.test.ts`
- Modify: `tests/memory/context-packet.test.ts`

- [ ] **Step 1: Write the failing service test for template import, export, reload, and summary**

Create `tests/characters/service.test.ts`:

```ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createCharacterService } from '../../src/characters/service.js';
import { loadSystemModule } from '../../src/modules/module-loader.js';

describe('createCharacterService', () => {
  it('imports from library, exports YAML, reloads edits, and derives summaries', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'codex-dm-characters-'));
    const db = createDatabase(path.join(dataDir, 'game.sqlite'));
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const repo = createCharacterRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );
    fs.mkdirSync(path.join(dataDir, 'characters', 'library', 'example-fantasy'), {
      recursive: true
    });
    fs.writeFileSync(
      path.join(dataDir, 'characters', 'library', 'example-fantasy', 'apprentice-scout.yaml'),
      `identity:\n  name: Tamsin Vale\n  archetype: Scout\nnarrative:\n  origin: Border watch apprentice\nmechanics:\n  core:\n    focus: awareness\nresources:\n  stamina:\n    current: 6\n    max: 6\n`,
      'utf8'
    );
    const service = createCharacterService({
      dataDir,
      repo,
      system
    });

    const characterId = service.importLibraryCharacter({
      campaignId,
      templateId: 'apprentice-scout'
    });

    expect(service.listSummaries(campaignId)).toEqual([
      {
        id: characterId,
        kind: 'player',
        displayName: 'Tamsin Vale',
        summary: ['Scout', 'Border watch apprentice']
      }
    ]);

    const exported = service.exportCharacter({ campaignId, characterId });
    expect(fs.existsSync(exported.filePath)).toBe(true);

    fs.writeFileSync(
      exported.filePath,
      `identity:\n  name: Tamsin Vale\n  archetype: Scout\nnarrative:\n  origin: River watch\nmechanics:\n  core:\n    focus: awareness\nresources:\n  stamina:\n    current: 6\n    max: 6\n`,
      'utf8'
    );

    service.reloadCharacter({ campaignId, characterId });

    expect(service.listSummaries(campaignId)[0]?.summary).toEqual(['Scout', 'River watch']);
  });
});
```

- [ ] **Step 2: Run the targeted service test to confirm failure**

Run:

```bash
npm test -- tests/characters/service.test.ts
```

Expected: FAIL because `createCharacterService` does not exist.

- [ ] **Step 3: Implement the service and update summary consumers**

Create `src/characters/service.ts`:

```ts
import { randomUUID } from 'node:crypto';
import { getPointer } from './json-pointer.js';
import { createCharacterSchemaValidator } from './schema-validator.js';
import {
  buildCampaignCharacterPath,
  buildLibraryCharacterPath,
  readYamlFile,
  writeYamlFile
} from './files.js';

export function createCharacterService(input: {
  dataDir: string;
  repo: {
    get: (id: string) => any;
    upsert: (value: any) => void;
    listByCampaign: (campaignId: string) => Array<{ id: string }>;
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
}) {
  const validator = createCharacterSchemaValidator(input.system.character.schemaPath);

  function summarize(character: { id: string; kind: string; sourceLibraryId?: string; moduleSheet: any }) {
    const displayName = String(
      getPointer(character.moduleSheet, input.system.character.mappings.displayName) ?? character.id
    );
    const summary = input.system.character.mappings.summary
      .map((pointer) => getPointer(character.moduleSheet, pointer))
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0);

    return {
      id: character.id,
      kind: character.kind,
      displayName,
      summary,
      ...(character.sourceLibraryId ? { sourceLibraryId: character.sourceLibraryId } : {})
    };
  }

  return {
    importLibraryCharacter(inputValue: { campaignId: string; templateId: string }) {
      const filePath = buildLibraryCharacterPath(
        input.dataDir,
        input.system.id,
        inputValue.templateId
      );
      const parsed = readYamlFile(filePath);
      const moduleSheet = validator.validate(parsed);
      const id = randomUUID();

      input.repo.upsert({
        id,
        campaignId: inputValue.campaignId,
        systemModuleId: input.system.id,
        systemModuleVersion: input.system.version,
        kind: 'player',
        sheetVersion: 1,
        sourceLibraryId: inputValue.templateId,
        moduleSheet,
        derivedCache: {
          summary: summarize({ id, kind: 'player', sourceLibraryId: inputValue.templateId, moduleSheet }).summary
        }
      });

      return id;
    },
    exportCharacter(inputValue: { campaignId: string; characterId: string }) {
      const character = input.repo.get(inputValue.characterId);
      if (!character || character.campaignId !== inputValue.campaignId) {
        throw new Error(`Character not found: ${inputValue.characterId}`);
      }

      const filePath = buildCampaignCharacterPath(
        input.dataDir,
        inputValue.campaignId,
        inputValue.characterId
      );
      writeYamlFile(filePath, character.moduleSheet);
      return { filePath };
    },
    reloadCharacter(inputValue: { campaignId: string; characterId: string }) {
      const character = input.repo.get(inputValue.characterId);
      if (!character || character.campaignId !== inputValue.campaignId) {
        throw new Error(`Character not found: ${inputValue.characterId}`);
      }

      const filePath = buildCampaignCharacterPath(
        input.dataDir,
        inputValue.campaignId,
        inputValue.characterId
      );
      const moduleSheet = validator.validate(readYamlFile(filePath));

      input.repo.upsert({
        ...character,
        sheetVersion: character.sheetVersion + 1,
        moduleSheet,
        derivedCache: {
          summary: summarize({ ...character, moduleSheet }).summary
        }
      });
    },
    listSummaries(campaignId: string) {
      return input.repo
        .listByCampaign(campaignId)
        .map(({ id }) => input.repo.get(id))
        .filter(Boolean)
        .map((character: any) => summarize(character));
    }
  };
}
```

Update `src/session/support.ts` so checkpoint snapshots use a `listCharacterSummaries` provider from the new character layer and no longer assume HP/level:

```ts
type SessionRepositoryLike = {
  listCharacterSummaries: (campaignId: string) => CharacterSummary[];
};
```

Update `src/memory/context-packet.ts` only if the test snapshots still assume the old shape; keep `party: CharacterSummary[]` but ensure examples and assertions use `displayName`/`summary`.

- [ ] **Step 4: Run the service and summary tests**

Run:

```bash
npm test -- tests/characters/service.test.ts tests/memory/context-packet.test.ts
```

Expected: PASS

- [ ] **Step 5: Commit the character service**

```bash
git add src/characters/service.ts src/memory/context-packet.ts src/session/support.ts tests/characters/service.test.ts tests/memory/context-packet.test.ts
git commit -m "feat: add character import export and summary service"
```

## Task 5: Add Prompt-Assisted Character Creation Drafts

**Files:**
- Create: `src/characters/creation-types.ts`
- Create: `src/characters/creation-service.ts`
- Create: `tests/characters/creation-service.test.ts`

- [ ] **Step 1: Write the failing draft-creation test**

Create `tests/characters/creation-service.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createCharacterCreationService } from '../../src/characters/creation-service.js';
import { loadSystemModule } from '../../src/modules/module-loader.js';

describe('createCharacterCreationService', () => {
  it('starts a prompt-assisted draft, applies a choice, and finalizes into a runtime character', async () => {
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );
    const service = createCharacterCreationService({
      system,
      suggest: async () => ({
        narrative: {
          origin: 'Moss-road caravan child'
        },
        stepPrompt: 'Scout or Hedge Mage?',
        suggestedStepId: 'archetype'
      })
    });

    const draft = await service.startDraft({
      seedPrompt: 'I want a sharp-eyed traveler with a sad past.'
    });

    expect(draft.currentStepId).toBe('archetype');
    expect(draft.nextPrompt).toContain('Scout');
    expect(draft.sheet.narrative.origin).toBe('Moss-road caravan child');

    const applied = service.applyChoice({
      draft,
      stepId: 'archetype',
      optionId: 'scout'
    });

    expect(applied.sheet.identity.archetype).toBe('Scout');
    expect(applied.sheet.mechanics.core.focus).toBe('awareness');
    expect(applied.currentStepId).toBe('origin');
  });
});
```

- [ ] **Step 2: Run the targeted creation test to confirm failure**

Run:

```bash
npm test -- tests/characters/creation-service.test.ts
```

Expected: FAIL because the draft creation service does not exist.

- [ ] **Step 3: Implement draft state and choice application**

Create `src/characters/creation-types.ts`:

```ts
export type CharacterCreationDraft = {
  draftId: string;
  sheet: Record<string, any>;
  currentStepId: string | null;
  completedStepIds: string[];
  nextPrompt: string | null;
};
```

Create `src/characters/creation-service.ts`:

```ts
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import YAML from 'yaml';
import { setPointer } from './json-pointer.js';
import { createCharacterSchemaValidator } from './schema-validator.js';
import type { CharacterCreationDraft } from './creation-types.js';

type CreationConfig = {
  type: 'prompt_assisted';
  steps: Array<{
    id: string;
    prompt: string;
    target?: string;
    options?: Array<{
      id: string;
      label: string;
      apply?: Array<{
        op: 'set';
        path: string;
        value: unknown;
      }>;
    }>;
  }>;
};

export function createCharacterCreationService(input: {
  system: {
    character: {
      creationPath: string;
      schemaPath: string;
    };
  };
  suggest: (input: { seedPrompt: string }) => Promise<{
    narrative?: Record<string, unknown>;
    stepPrompt?: string;
    suggestedStepId?: string;
  }>;
}) {
  const config = YAML.parse(fs.readFileSync(input.system.character.creationPath, 'utf8')) as CreationConfig;
  const validator = createCharacterSchemaValidator(input.system.character.schemaPath);

  return {
    async startDraft(inputValue: { seedPrompt: string }): Promise<CharacterCreationDraft> {
      const suggestion = await input.suggest({ seedPrompt: inputValue.seedPrompt });
      const firstStep = config.steps[0] ?? null;
      return {
        draftId: randomUUID(),
        currentStepId: suggestion.suggestedStepId ?? firstStep?.id ?? null,
        completedStepIds: [],
        nextPrompt: suggestion.stepPrompt ?? firstStep?.prompt ?? null,
        sheet: {
          identity: { name: 'Unnamed', archetype: '' },
          narrative: {
            origin: '',
            ...(suggestion.narrative ?? {})
          },
          mechanics: { core: {} },
          resources: { stamina: { current: 6, max: 6 } }
        }
      };
    },
    applyChoice(inputValue: {
      draft: CharacterCreationDraft;
      stepId: string;
      optionId: string;
    }): CharacterCreationDraft {
      const step = config.steps.find((entry) => entry.id === inputValue.stepId);
      if (!step) {
        throw new Error(`Unknown creation step: ${inputValue.stepId}`);
      }
      const option = step.options?.find((entry) => entry.id === inputValue.optionId);
      if (!option) {
        throw new Error(`Unknown option "${inputValue.optionId}" for step "${inputValue.stepId}"`);
      }

      const nextSheet = (option.apply ?? []).reduce(
        (sheet, operation) => setPointer(sheet, operation.path, operation.value),
        inputValue.draft.sheet
      );
      validator.validate(nextSheet);
      const currentIndex = config.steps.findIndex((entry) => entry.id === step.id);
      const nextStep = config.steps[currentIndex + 1] ?? null;

      return {
        ...inputValue.draft,
        sheet: nextSheet,
        currentStepId: nextStep?.id ?? null,
        completedStepIds: [...inputValue.draft.completedStepIds, step.id],
        nextPrompt: nextStep?.prompt ?? null
      };
    }
  };
}
```

- [ ] **Step 4: Run the draft-creation test**

Run:

```bash
npm test -- tests/characters/creation-service.test.ts
```

Expected: PASS

- [ ] **Step 5: Commit the draft creation flow**

```bash
git add src/characters/creation-types.ts src/characters/creation-service.ts tests/characters/creation-service.test.ts
git commit -m "feat: add prompt assisted character creation drafts"
```

## Task 6: Expose Character Runtime Through MCP Tools, Session Bootstrap, And Character Creation Commands

**Files:**
- Modify: `src/engine/tool-registry.ts`
- Modify: `src/engine/persistent-tool-registry.ts`
- Modify: `src/mcp/server.ts`
- Modify: `src/app/bootstrap.ts`
- Modify: `src/gm/codex-gm.ts`
- Modify: `src/terminal/commands.ts`
- Modify: `src/db/repositories/session-repository.ts`
- Modify: `tests/engine/tool-registry.test.ts`
- Modify: `tests/app/live-session.test.ts`
- Modify: `tests/gm/codex-gm.test.ts`
- Modify: `README.md`

- [ ] **Step 1: Write the failing integration tests for commands and tool execution**

Add to `tests/engine/tool-registry.test.ts`:

```ts
  it('routes character tools to the character service', async () => {
    const registry = createToolRegistry({
      lookupRule: async () => [],
      loadScene: async () => ({ locationId: 'camp', title: 'Camp', summary: '', activeNpcIds: [], openThreads: [], round: 0 }),
      saveScene: async () => ({ ok: true }),
      saveCheckpoint: async () => 'cp-1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [{ id: 'pc-1', kind: 'player', displayName: 'Nim', summary: ['Scout'] }],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true })
    });

    await expect(registry.execute('list_characters', {})).resolves.toEqual([
      { id: 'pc-1', kind: 'player', displayName: 'Nim', summary: ['Scout'] }
    ]);
    await expect(registry.execute('export_character_yaml', { characterId: 'pc-1' })).resolves.toEqual({
      filePath: '/tmp/pc-1.yaml'
    });
  });
```

Add to `tests/app/live-session.test.ts`:

```ts
  it('supports character import, creation draft, export, and reload commands', async () => {
    const dataDir = await createTempDir();
    await fs.mkdir(path.join(dataDir, 'characters', 'library', 'example-fantasy'), {
      recursive: true
    });
    await fs.writeFile(
      path.join(dataDir, 'characters', 'library', 'example-fantasy', 'apprentice-scout.yaml'),
      `identity:\n  name: Tamsin Vale\n  archetype: Scout\nnarrative:\n  origin: Border watch apprentice\nmechanics:\n  core:\n    focus: awareness\nresources:\n  stamina:\n    current: 6\n    max: 6\n`,
      'utf8'
    );
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        generateCharacterSuggestion: async () => ({
          narrative: { origin: 'Moss-road caravan child' },
          stepPrompt: 'Scout or Hedge Mage?',
          suggestedStepId: 'archetype'
        }),
        runNarration: async () => 'unused'
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    expect(importResult.output).toContain('Character imported');

    const createResult = await session.handleInput('/character create sharp-eyed traveler');
    expect(createResult.output).toContain('Scout or Hedge Mage?');

    const chooseResult = await session.handleInput('/character choose scout');
    expect(chooseResult.output).toContain('Ask where the character learned their craft.');

    const listResult = await session.handleInput('/character list');
    expect(listResult.output).toContain('Tamsin Vale');

    const exportResult = await session.handleInput('/character export');
    expect(exportResult.output).toContain('.yaml');

    const reloadResult = await session.handleInput('/character reload');
    expect(reloadResult.output).toContain('Character reloaded');
  });
```

Add to `tests/gm/codex-gm.test.ts`:

```ts
    expect(createClient).toHaveBeenCalledWith(
      subscriptionConfig,
      expect.objectContaining({
        config: expect.objectContaining({
          mcp_servers: {
            codex_dm: {
              args: expect.arrayContaining([
                '--campaign-id',
                'campaign-1'
              ]),
              command: process.execPath
            }
          }
        })
      })
    );
```

- [ ] **Step 2: Run the integration tests to confirm failure**

Run:

```bash
npm test -- tests/engine/tool-registry.test.ts tests/app/live-session.test.ts
```

Expected: FAIL because the new character tools and commands are not implemented.

- [ ] **Step 3: Extend the tool registry and persistent runtime wiring**

Update `src/engine/tool-registry.ts`:

```ts
type ToolDeps = {
  lookupRule: (query: string) => Promise<unknown>;
  loadScene: () => Promise<unknown>;
  saveScene: (input: unknown) => Promise<unknown>;
  saveCheckpoint: (label: string) => Promise<string>;
  loadCheckpoint: (checkpointId: string) => Promise<unknown>;
  listCharacters: () => Promise<unknown>;
  exportCharacter: (input: { characterId: string }) => Promise<unknown>;
  reloadCharacter: (input: { characterId: string }) => Promise<unknown>;
};

        case 'list_characters':
          return deps.listCharacters();
        case 'export_character_yaml':
          return deps.exportCharacter({ characterId: String(input.characterId) });
        case 'reload_character_yaml':
          return deps.reloadCharacter({ characterId: String(input.characterId) });
```

Update `src/gm/codex-gm.ts` and `src/mcp/server.ts` so the MCP runtime receives `campaignId`:

```ts
// src/gm/codex-gm.ts
type GmRuntimeOptions = {
  campaignId: string;
  dataDir: string;
  sessionId: string;
  systemModuleId: string;
  systemModuleVersion: string;
};
```

and include:

```ts
'--campaign-id',
options.campaignId,
```

Then parse it in `src/mcp/server.ts`:

```ts
type CliOptions = {
  campaignId: string;
  dataFile: string;
  systemsRoot: string;
  systemId: string;
  systemVersion: string;
  sessionId: string;
};
```

and:

```ts
case '--campaign-id':
  campaignId = value;
  index += 1;
  break;
```

Update `src/engine/persistent-tool-registry.ts` to instantiate `createCharacterRepository`, `createCharacterService`, and wire:

```ts
  const characters = createCharacterRepository(db);
  const characterService = createCharacterService({
    dataDir: path.resolve(path.join(path.dirname(options.dataFile), '..')),
    repo: characters,
    system
  });

  listCharacters: async () => characterService.listSummaries(options.campaignId),
  exportCharacter: async ({ characterId }) =>
    characterService.exportCharacter({ campaignId: options.campaignId, characterId }),
  reloadCharacter: async ({ characterId }) => {
    characterService.reloadCharacter({ campaignId: options.campaignId, characterId });
    return { ok: true };
  }
```

Update `src/mcp/server.ts` to register:

```ts
  server.registerTool(
    'list_characters',
    {
      description: 'List character summaries for the active campaign.',
      inputSchema: {},
      outputSchema: {
        characters: z.array(
          z.object({
            id: z.string(),
            kind: z.string(),
            displayName: z.string(),
            summary: z.array(z.string()),
            sourceLibraryId: z.string().optional()
          })
        )
      }
    },
    async () => buildReply({ characters: await registry.execute('list_characters', {}) as any[] })
  );
```

and:

```ts
  server.registerTool(
    'export_character_yaml',
    {
      description: 'Write the current character sheet to a campaign YAML file.',
      inputSchema: {
        characterId: z.string().min(1)
      },
      outputSchema: {
        filePath: z.string()
      }
    },
    async ({ characterId }) =>
      buildReply(await registry.execute('export_character_yaml', { characterId }) as { filePath: string })
  );
```

and:

```ts
  server.registerTool(
    'reload_character_yaml',
    {
      description: 'Reload a character sheet from its exported YAML file.',
      inputSchema: {
        characterId: z.string().min(1)
      },
      outputSchema: {
        ok: z.literal(true)
      }
    },
    async ({ characterId }) =>
      buildReply(await registry.execute('reload_character_yaml', { characterId }) as { ok: true })
  );
```

- [ ] **Step 4: Add `/character` command handling in the live session and update docs**

Extend `src/terminal/commands.ts` only if needed for subcommand parsing; the current parser can already return:

```ts
{ name: 'character', args: ['list'] }
```

Update `src/app/bootstrap.ts` to create the character repo/service and handle:

```ts
    let activeCharacterDraft: CharacterCreationDraft | null = null;

    if (command?.name === 'character') {
      const [action, ...rest] = command.args;

      if (action === 'list') {
        const characters = characterService.listSummaries(campaignId);
        return {
          output: characters.length === 0
            ? 'No characters in campaign.'
            : characters
                .map((entry) => `${entry.displayName}: ${entry.summary.join(' | ')}`)
                .join('\n')
        };
      }

      if (action === 'import') {
        const templateId = rest.join(' ').trim();
        if (!templateId) {
          return { output: 'Usage: /character import <template-id>' };
        }
        const characterId = characterService.importLibraryCharacter({ campaignId, templateId });
        eventLog.append(sessionId, 'character_imported', { characterId, templateId });
        return { output: `Character imported: ${characterId}` };
      }

      if (action === 'create') {
        const seedPrompt = rest.join(' ').trim();
        if (!seedPrompt) {
          return { output: 'Usage: /character create <prompt>' };
        }
        activeCharacterDraft = await creationService.startDraft({ seedPrompt });
        eventLog.append(sessionId, 'character_creation_started', {
          draftId: activeCharacterDraft.draftId,
          currentStepId: activeCharacterDraft.currentStepId
        });
        return {
          output: activeCharacterDraft.nextPrompt ?? 'Character draft started.'
        };
      }

      if (action === 'choose') {
        const optionId = rest.join(' ').trim();
        if (!activeCharacterDraft || !activeCharacterDraft.currentStepId) {
          return { output: 'No active character draft.' };
        }
        if (!optionId) {
          return { output: 'Usage: /character choose <option-id>' };
        }
        activeCharacterDraft = creationService.applyChoice({
          draft: activeCharacterDraft,
          stepId: activeCharacterDraft.currentStepId,
          optionId
        });
        eventLog.append(sessionId, 'character_creation_choice_applied', {
          draftId: activeCharacterDraft.draftId,
          completedStepIds: activeCharacterDraft.completedStepIds
        });
        return {
          output: activeCharacterDraft.nextPrompt ?? 'Draft updated.'
        };
      }

      if (action === 'export') {
        const [first] = characterService.listSummaries(campaignId);
        if (!first) {
          return { output: 'No characters to export.' };
        }
        const result = characterService.exportCharacter({ campaignId, characterId: first.id });
        eventLog.append(sessionId, 'character_exported', { characterId: first.id, filePath: result.filePath });
        return { output: `Character exported: ${result.filePath}` };
      }

      if (action === 'reload') {
        const [first] = characterService.listSummaries(campaignId);
        if (!first) {
          return { output: 'No characters to reload.' };
        }
        characterService.reloadCharacter({ campaignId, characterId: first.id });
        eventLog.append(sessionId, 'character_reloaded', { characterId: first.id });
        return { output: `Character reloaded: ${first.displayName}` };
      }

      return { output: 'Usage: /character <list|import|create|choose|export|reload>' };
    }
```

Update `README.md` to add:

```md
- `/character list` shows campaign character summaries
- `/character import <template-id>` copies a library template into the campaign
- `/character create <prompt>` starts a prompt-assisted character draft
- `/character choose <option-id>` applies the next draft choice
- `/character export` writes the first campaign character to YAML
- `/character reload` reloads the exported YAML back into runtime state
```

- [ ] **Step 5: Run the integration tests, then the full verification suite, and commit**

Run:

```bash
npm test -- tests/engine/tool-registry.test.ts tests/app/live-session.test.ts tests/gm/codex-gm.test.ts
npm run check
npm test
```

Expected:

- targeted tests PASS
- `npm run check` PASS
- `npm test` PASS

Commit:

```bash
git add src/engine/tool-registry.ts src/engine/persistent-tool-registry.ts src/mcp/server.ts src/gm/codex-gm.ts src/app/bootstrap.ts src/terminal/commands.ts README.md tests/engine/tool-registry.test.ts tests/app/live-session.test.ts tests/gm/codex-gm.test.ts
git commit -m "feat: expose character runtime through cli and mcp"
```

## Self-Review

### Spec coverage

This plan covers:

- minimal shared envelope and module-owned `moduleSheet`
- JSON Schema in YAML
- explicit field mappings
- library template vs campaign instance split
- copy-on-import behavior
- YAML export and explicit reload
- whole-document validation and derived cache
- prompt-assisted creation draft flow with step-by-step mechanical validation
- runtime integration through deterministic tools and session commands

This plan intentionally does not cover later epics such as combat or resolution.

### Placeholder scan

Before implementation, visually scan the plan for unresolved placeholders, vague “handle it later” wording, or task descriptions that defer concrete details.

Expected: no unresolved placeholders or vague implementation language in the execution tasks.

### Type consistency

Check these boundaries during implementation:

- `CharacterSummary` uses `displayName` + `summary`, not legacy HP/level fields
- `runtime_characters` is the canonical runtime table, not the legacy `characters` table
- `moduleSheet` remains module-owned and whole-document validated
- `creation/character.yaml` drives draft steps; the app does not hardcode example-fantasy choices outside the fixture

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-04-18-codex-dm-character-runtime-implementation.md`.

Two execution options:

1. Subagent-Driven (recommended) - I dispatch a fresh subagent per task, review between tasks, fast iteration
2. Inline Execution - Execute tasks in this session using executing-plans, batch execution with checkpoints
