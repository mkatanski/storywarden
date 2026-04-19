# Module Authoring Support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Epic 9 by adding a shared module-validation pipeline, a repo-local `npm run module:check -- ...` author workflow, stricter cross-file contract checks, authoring-only module examples, and one richer non-D&D reference pack without expanding runtime mechanics.

**Architecture:** Keep the shipped runtime module contract in `src/modules/` as the canonical surface and add authoring support around it rather than reopening the older speculative `actions/` design. Factor validation into shared library code that both runtime loading and the new `module:check` command reuse, then layer authoring-only example execution and one richer reference module on top of the same existing resolution, resource/effect/recovery, and cadence services.

**Tech Stack:** TypeScript, Node.js 22, `tsx`, `yaml`, `zod`, `ajv`, `better-sqlite3`, `vitest`, existing module loader, existing in-memory SQLite test patterns, existing deterministic runtime services

---

## Scope Check

This plan implements one approved Epic 9 slice:

- shared module diagnostics and validation
- repo-local `npm run module:check -- <system-id>[@<version>]`
- coherent JSON Pointer validation across the existing module contract
- cross-file integrity checks for the already shipped runtime primitives
- authoring-only `examples/` loading and execution
- one richer non-D&D reference pack
- doc updates that explicitly align documentation with the shipped contract

It intentionally stops before:

- executable `actions/*.yaml`
- a generic action DSL
- any new runtime mechanic beyond stricter validation around shipped primitives
- a universal derived-value engine
- module generation or scaffolding
- D&D module implementation

These slices should remain one implementation plan rather than being split. They
share the same module-loading boundary, the same diagnostics model, and the same
existing runtime services.

## File Map

### Validation and command surface

- Modify: `package.json`
- Create: `src/modules/diagnostics.ts`
- Create: `src/modules/validation.ts`
- Create: `src/modules/checker.ts`
- Create: `src/module-check-cli.ts`
- Modify: `src/modules/module-loader.ts`

### Shared JSON Pointer validation

- Modify: `src/characters/json-pointer.ts`
- Modify: `src/modules/types.ts`
- Modify: `src/characters/creation-service.ts`
- Modify: `src/character-state/types.ts`
- Modify: `src/resolution/types.ts`

### Cross-file integrity checks

- Modify: `src/cadence/definition-loader.ts`
- Modify: `src/modules/validation.ts`

### Authoring-only examples

- Create: `src/modules/examples.ts`
- Create: `tests/modules/module-check.test.ts`
- Create: `tests/modules/examples.test.ts`
- Modify: `tests/modules/module-loader.test.ts`
- Modify: `tests/character-state/definition-loader.test.ts`
- Modify: `tests/cadence/definition-loader.test.ts`

### Richer reference module

- Create: `systems/reference-adventure/0.1.0/module.yaml`
- Create: `systems/reference-adventure/0.1.0/schema/character.yaml`
- Create: `systems/reference-adventure/0.1.0/schema/resources.yaml`
- Create: `systems/reference-adventure/0.1.0/schema/effects.yaml`
- Create: `systems/reference-adventure/0.1.0/creation/character.yaml`
- Create: `systems/reference-adventure/0.1.0/resolution/profiles.yaml`
- Create: `systems/reference-adventure/0.1.0/cadence/definitions.yaml`
- Create: `systems/reference-adventure/0.1.0/rules/awareness.yaml`
- Create: `systems/reference-adventure/0.1.0/rules/expedition.yaml`
- Create: `systems/reference-adventure/0.1.0/prompts/en/gm_contract.md`
- Create: `systems/reference-adventure/0.1.0/prompts/en/gm_narration.md`
- Create: `systems/reference-adventure/0.1.0/prompts/en/rules_rulings.md`
- Create: `systems/reference-adventure/0.1.0/examples/passive_watch.yaml`
- Create: `systems/reference-adventure/0.1.0/examples/resource_spend.yaml`
- Create: `systems/reference-adventure/0.1.0/examples/effect_cycle.yaml`
- Create: `systems/reference-adventure/0.1.0/examples/recovery_breather.yaml`
- Create: `systems/reference-adventure/0.1.0/examples/cadence_combat.yaml`
- Create: `systems/reference-adventure/0.1.0/examples/character_valid.yaml`
- Create: `systems/reference-adventure/0.1.0/README.md`

### Docs

- Modify: `README.md`
- Modify: `docs/current-state.md`
- Modify: `docs/platform-readiness-epics.md`
- Modify: `systems/README.md`

## Task 1: Add Shared Diagnostics And The Repo-Local `module:check` Entry Point

**Files:**
- Modify: `package.json`
- Create: `src/modules/diagnostics.ts`
- Create: `src/modules/validation.ts`
- Create: `src/modules/checker.ts`
- Create: `src/module-check-cli.ts`
- Modify: `src/modules/module-loader.ts`
- Create: `tests/modules/module-check.test.ts`

- [ ] **Step 1: Write the failing tests for shared diagnostics and target parsing**

Create `tests/modules/module-check.test.ts`:

```ts
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  formatModuleDiagnostics,
  hasModuleErrors
} from '../../src/modules/diagnostics.js';
import { parseModuleCheckTarget } from '../../src/modules/checker.js';
import { checkSystemModuleRoot } from '../../src/modules/validation.js';

function createBrokenModuleRoot() {
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-'));
  const schemaDir = path.join(rootDir, 'schema');
  const creationDir = path.join(rootDir, 'creation');

  mkdirSync(schemaDir, { recursive: true });
  mkdirSync(creationDir, { recursive: true });

  writeFileSync(
    path.join(rootDir, 'module.yaml'),
    [
      'id: broken-pack',
      'version: 0.1.0',
      'displayName: Broken Pack',
      'engineVersion: 1',
      'defaultLocale: en',
      'supportedLocales:',
      '  - en',
      'schema:',
      '  character: schema/character.yaml',
      '  resources: schema/resources.yaml',
      '  effects: schema/effects.yaml',
      'character:',
      '  creation: creation/character.yaml',
      '  mappings:',
      '    displayName: /identity/name',
      '    summary:',
      '      - /identity/archetype',
      'rules: []',
      'prompts:',
      '  root: prompts',
      'extensions:',
      '  mode: declarative'
    ].join('\\n'),
    'utf8'
  );

  writeFileSync(path.join(schemaDir, 'character.yaml'), 'type: object', 'utf8');
  writeFileSync(path.join(schemaDir, 'resources.yaml'), 'resources: []\\nrecoveries: []', 'utf8');
  writeFileSync(path.join(schemaDir, 'effects.yaml'), 'effects: []', 'utf8');
  writeFileSync(
    path.join(creationDir, 'character.yaml'),
    ['type: prompt_assisted', 'steps: []'].join('\\n'),
    'utf8'
  );

  return rootDir;
}

describe('module validation diagnostics', () => {
  it('parses system-id and system-id@version targets', () => {
    expect(parseModuleCheckTarget('example-fantasy')).toEqual({
      systemId: 'example-fantasy'
    });

    expect(parseModuleCheckTarget('example-fantasy@0.2.0')).toEqual({
      systemId: 'example-fantasy',
      version: '0.2.0'
    });
  });

  it('returns structured diagnostics instead of throwing on invalid modules', () => {
    const rootDir = createBrokenModuleRoot();
    const result = checkSystemModuleRoot(pathToFileURL(`${rootDir}/`));

    expect(result.module).toBeNull();
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          severity: 'error',
          code: 'module.prompts_root_missing'
        })
      ])
    );
    expect(formatModuleDiagnostics(result.diagnostics)).toContain(
      'module.prompts_root_missing'
    );
  });
});
```

- [ ] **Step 2: Run the targeted tests to verify they fail**

Run:

```bash
npm test -- tests/modules/module-check.test.ts
```

Expected:

- FAIL because `src/modules/diagnostics.ts`, `src/modules/checker.ts`, and
  `src/modules/validation.ts` do not exist yet

- [ ] **Step 3: Implement the shared diagnostics model**

Create `src/modules/diagnostics.ts`:

```ts
export type ModuleDiagnostic = {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  file?: string;
  path?: string;
  related?: Array<{
    file?: string;
    path?: string;
    message: string;
  }>;
};

export function hasModuleErrors(diagnostics: ModuleDiagnostic[]) {
  return diagnostics.some((diagnostic) => diagnostic.severity === 'error');
}

export function formatModuleDiagnostics(diagnostics: ModuleDiagnostic[]) {
  return diagnostics
    .map((diagnostic) => {
      const location = [diagnostic.file, diagnostic.path].filter(Boolean).join(':');
      const head = location.length > 0
        ? `${diagnostic.severity} ${diagnostic.code} ${location}`
        : `${diagnostic.severity} ${diagnostic.code}`;
      const related = (diagnostic.related ?? [])
        .map((entry) => {
          const entryLocation = [entry.file, entry.path].filter(Boolean).join(':');
          return entryLocation.length > 0
            ? `  related ${entryLocation} ${entry.message}`
            : `  related ${entry.message}`;
        })
        .join('\\n');

      return related.length > 0
        ? `${head} ${diagnostic.message}\\n${related}`
        : `${head} ${diagnostic.message}`;
    })
    .join('\\n');
}
```

- [ ] **Step 4: Implement shared validation and the thin command wrapper**

Create `src/modules/validation.ts`:

```ts
import { fileURLToPath } from 'node:url';
import type { LoadedSystemModule } from './types.js';
import {
  formatModuleDiagnostics,
  hasModuleErrors,
  type ModuleDiagnostic
} from './diagnostics.js';
import { checkModuleRootAndLoad, type CheckedModuleRootResult } from './module-loader.js';

export type CheckedSystemModule = {
  rootDir: string;
  module: LoadedSystemModule | null;
  diagnostics: ModuleDiagnostic[];
};

export function checkSystemModuleRoot(root: URL): CheckedSystemModule {
  const rootDir = fileURLToPath(root);
  const result: CheckedModuleRootResult = checkModuleRootAndLoad(root);

  return {
    rootDir,
    module: result.module,
    diagnostics: result.diagnostics
  };
}

export function assertCheckedModule(result: CheckedSystemModule): LoadedSystemModule {
  if (!result.module || hasModuleErrors(result.diagnostics)) {
    throw new Error(formatModuleDiagnostics(result.diagnostics));
  }

  return result.module;
}
```

Modify `src/modules/module-loader.ts` so the public loader wraps shared validation:

```ts
import {
  formatModuleDiagnostics,
  hasModuleErrors,
  type ModuleDiagnostic
} from './diagnostics.js';

export type CheckedModuleRootResult = {
  module: LoadedSystemModule | null;
  diagnostics: ModuleDiagnostic[];
};

export function checkModuleRootAndLoad(root: URL): CheckedModuleRootResult {
  const diagnostics: ModuleDiagnostic[] = [];

  try {
    const module = loadModuleRootInternal(root, diagnostics);
    return {
      module: hasModuleErrors(diagnostics) ? null : module,
      diagnostics
    };
  } catch (error) {
    diagnostics.push({
      severity: 'error',
      code: 'module.load_failed',
      message: error instanceof Error ? error.message : String(error)
    });
    return {
      module: null,
      diagnostics
    };
  }
}

export function loadSystemModule(root: URL): LoadedSystemModule {
  const result = checkModuleRootAndLoad(root);

  if (!result.module || hasModuleErrors(result.diagnostics)) {
    throw new Error(formatModuleDiagnostics(result.diagnostics));
  }

  return result.module;
}
```

Create `src/modules/checker.ts`:

```ts
import { pathToFileURL } from 'node:url';
import { discoverInstalledModules } from './discovery.js';
import { checkSystemModuleRoot } from './validation.js';

export type ModuleCheckTarget = {
  systemId: string;
  version?: string;
};

export function parseModuleCheckTarget(input: string): ModuleCheckTarget {
  const [systemId, version] = input.split('@');

  return version
    ? { systemId, version }
    : { systemId };
}

export function checkInstalledModules(root: URL, target?: ModuleCheckTarget) {
  return discoverInstalledModules(root)
    .filter((module) =>
      !target
        ? true
        : module.id === target.systemId &&
          (target.version ? module.version === target.version : true)
    )
    .map((module) => checkSystemModuleRoot(pathToFileURL(`${module.rootDir}/`)));
}
```

Create `src/module-check-cli.ts`:

```ts
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  formatModuleDiagnostics,
  hasModuleErrors
} from './modules/diagnostics.js';
import {
  checkInstalledModules,
  parseModuleCheckTarget
} from './modules/checker.js';

const SYSTEMS_ROOT = new URL('../systems/', import.meta.url);

export function runModuleCheck(argv = process.argv.slice(2)) {
  const target = argv[0] ? parseModuleCheckTarget(argv[0]) : undefined;
  const results = checkInstalledModules(SYSTEMS_ROOT, target);

  if (target && results.length === 0) {
    console.error(`No installed module matched ${argv[0]}`);
    return 1;
  }

  let exitCode = 0;

  for (const result of results) {
    const label = result.module
      ? `${result.module.id}@${result.module.version}`
      : path.basename(result.rootDir);

    if (result.diagnostics.length === 0) {
      console.log(`OK ${label}`);
      continue;
    }

    console.log(`CHECK ${label}`);
    console.log(formatModuleDiagnostics(result.diagnostics));

    if (hasModuleErrors(result.diagnostics)) {
      exitCode = 1;
    }
  }

  return exitCode;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = runModuleCheck();
}
```

Modify `package.json`:

```json
{
  "scripts": {
    "dev": "tsx src/cli.ts",
    "module:check": "tsx src/module-check-cli.ts",
    "test": "vitest run",
    "test:watch": "vitest",
    "check": "tsc --noEmit"
  }
}
```

- [ ] **Step 5: Run the tests and the new command**

Run:

```bash
npm test -- tests/modules/module-check.test.ts tests/modules/module-loader.test.ts
npm run module:check -- example-fantasy@0.2.0
```

Expected:

- `tests/modules/module-check.test.ts`: PASS
- `tests/modules/module-loader.test.ts`: PASS
- `npm run module:check -- example-fantasy@0.2.0`: prints `OK example-fantasy@0.2.0`

- [ ] **Step 6: Commit**

Run:

```bash
git add package.json src/modules/diagnostics.ts src/modules/validation.ts src/modules/checker.ts src/module-check-cli.ts src/modules/module-loader.ts tests/modules/module-check.test.ts
git commit -m "feat: add shared module check diagnostics"
```

## Task 2: Unify Safe JSON Pointer Validation Across The Existing Authoring Contract

**Files:**
- Modify: `src/characters/json-pointer.ts`
- Modify: `src/modules/types.ts`
- Modify: `src/characters/creation-service.ts`
- Modify: `src/character-state/types.ts`
- Modify: `src/resolution/types.ts`
- Modify: `tests/modules/module-loader.test.ts`
- Modify: `tests/character-state/definition-loader.test.ts`

- [ ] **Step 1: Write the failing pointer-validation tests**

Append these cases to `tests/modules/module-loader.test.ts`:

```ts
  it('rejects invalid character mapping resource paths before runtime use', () => {
    const moduleRoot = createModuleRoot({
      extraCharacterLines: [
        '    resourcePaths:',
        '      stamina: identity/name'
      ]
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /Invalid JSON Pointer/
    );
  });

  it('rejects invalid creation targets before character drafting starts', () => {
    const moduleRoot = createModuleRoot({
      characterCreationLines: [
        'type: prompt_assisted',
        'steps:',
        '  - id: archetype',
        '    prompt: Ask what kind of hero they want to be.',
        '    target: identity/archetype'
      ]
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /Invalid JSON Pointer/
    );
  });
```

Append this case to `tests/character-state/definition-loader.test.ts`:

```ts
  it('rejects invalid character_pointer paths in resource definitions', () => {
    const { resourcesPath, effectsPath } = writeDefinitionFiles(
      [
        'resources:',
        '  - id: stamina',
        '    visibility: public',
        '    initialValue:',
        '      kind: character_pointer',
        '      source: module_sheet',
        '      path: mechanics/core/staminaStart',
        '    maxValue:',
        '      kind: fixed',
        '      value: 6',
        'recoveries: []'
      ].join('\\n'),
      ['effects: []'].join('\\n')
    );

    expect(() =>
      loadCharacterStateDefinitions({
        resourcesPath,
        effectsPath
      })
    ).toThrowError(/Invalid JSON Pointer/);
  });
```

- [ ] **Step 2: Run the targeted tests to verify they fail**

Run:

```bash
npm test -- tests/modules/module-loader.test.ts tests/character-state/definition-loader.test.ts
```

Expected:

- FAIL because `resourcePaths`, `target`, and `character_pointer.path` are still
  plain strings in the current contract

- [ ] **Step 3: Export one shared pointer validator from the existing pointer utility**

Modify `src/characters/json-pointer.ts`:

```ts
export function assertValidJsonPointer(pointer: string) {
  pointerSegments(pointer);
  return pointer;
}

export function isValidJsonPointer(pointer: string) {
  try {
    assertValidJsonPointer(pointer);
    return true;
  } catch {
    return false;
  }
}
```

- [ ] **Step 4: Reuse the shared validator across module-owned authoring schemas**

Modify `src/modules/types.ts`:

```ts
import { z } from 'zod';
import { assertValidJsonPointer } from '../characters/json-pointer.js';

function refineJsonPointer(value: string, ctx: z.RefinementCtx) {
  try {
    assertValidJsonPointer(value);
  } catch (error) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: error instanceof Error ? error.message : String(error)
    });
  }
}

const jsonPointerPathSchema = z.string().superRefine(refineJsonPointer);

export const characterMappingsSchema = z.object({
  displayName: jsonPointerPathSchema,
  summary: z.array(jsonPointerPathSchema).default([]),
  primaryTraits: z.array(jsonPointerPathSchema).default([]),
  resourcePaths: z.record(z.string(), jsonPointerPathSchema).default({})
}).strict();
```

Modify `src/characters/creation-service.ts`:

```ts
import { setPointer, assertValidJsonPointer } from './json-pointer.js';

function refineJsonPointer(value: string, ctx: z.RefinementCtx) {
  try {
    assertValidJsonPointer(value);
  } catch (error) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: error instanceof Error ? error.message : String(error)
    });
  }
}

const jsonPointerPathSchema = z.string().superRefine(refineJsonPointer);

const creationOperationSchema = z.object({
  op: z.literal('set'),
  path: jsonPointerPathSchema,
  value: z.unknown()
}).strict();

const creationStepSchema = z.object({
  id: z.string().min(1),
  prompt: z.string().min(1),
  target: jsonPointerPathSchema.optional(),
  options: z.array(creationOptionSchema).default([])
}).strict();
```

Modify `src/character-state/types.ts`:

```ts
import { z } from 'zod';
import { assertValidJsonPointer } from '../characters/json-pointer.js';

const jsonPointerPathSchema = z.string().superRefine((value, ctx) => {
  try {
    assertValidJsonPointer(value);
  } catch (error) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: error instanceof Error ? error.message : String(error)
    });
  }
});

const characterPointerNumericSourceSchema = z.object({
  kind: z.literal('character_pointer'),
  source: z.enum(['module_sheet', 'derived_cache']),
  path: jsonPointerPathSchema,
  default: z.number().int().min(0).optional()
}).strict();
```

Modify `src/resolution/types.ts` to replace its local pointer validator with the
same shared helper:

```ts
import { z } from 'zod';
import { assertValidJsonPointer } from '../characters/json-pointer.js';

function validateJsonPointerPath(path: string, ctx: z.RefinementCtx) {
  try {
    assertValidJsonPointer(path);
  } catch (error) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: error instanceof Error ? error.message : String(error)
    });
  }
}
```

- [ ] **Step 5: Run the tests to verify the stricter pointer rules**

Run:

```bash
npm test -- tests/modules/module-loader.test.ts tests/character-state/definition-loader.test.ts tests/resolution/profile-loader.test.ts
```

Expected:

- all three suites PASS
- the existing resolution profile tests still PASS after the validator reuse

- [ ] **Step 6: Commit**

Run:

```bash
git add src/characters/json-pointer.ts src/modules/types.ts src/characters/creation-service.ts src/character-state/types.ts src/resolution/types.ts tests/modules/module-loader.test.ts tests/character-state/definition-loader.test.ts
git commit -m "feat: unify module pointer validation"
```

## Task 3: Add Pack-Integrity Checks For The Shipped Module Contract

**Files:**
- Modify: `src/cadence/definition-loader.ts`
- Modify: `src/modules/validation.ts`
- Modify: `tests/cadence/definition-loader.test.ts`
- Modify: `tests/modules/module-loader.test.ts`

- [ ] **Step 1: Write the failing pack-integrity tests**

Append these cases to `tests/cadence/definition-loader.test.ts`:

```ts
  it('rejects duplicate ids inside cadence collections', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'cadence-defs-'));
    const file = path.join(root, 'definitions.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      file,
      [
        'counters:',
        '  - id: round',
        '  - id: round'
      ].join('\\n'),
      'utf8'
    );

    expect(() => loadCadenceDefinitions(file)).toThrowError(/duplicate cadence counter id/i);
  });
```

Append these cases to `tests/modules/module-loader.test.ts`:

Also update the existing import list in `tests/modules/module-loader.test.ts`
to include `cpSync` from `node:fs` before adding the copied-module cases:

```ts
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
```

```ts
  it('rejects profile-linked initiative definitions that reference a missing resolution profile', () => {
    const moduleRoot = createModuleRoot({
      extraTopLevelLines: [
        'resolution:',
        '  profiles: resolution/profiles.yaml',
        'cadence:',
        '  definitions: cadence/definitions.yaml'
      ]
    });

    mkdirSync(path.join(moduleRoot, 'resolution'), { recursive: true });
    mkdirSync(path.join(moduleRoot, 'cadence'), { recursive: true });
    writeFileSync(
      path.join(moduleRoot, 'resolution', 'profiles.yaml'),
      ['profiles: []'].join('\\n'),
      'utf8'
    );
    writeFileSync(
      path.join(moduleRoot, 'cadence', 'definitions.yaml'),
      [
        'initiative:',
        '  mode: profile',
        '  profileId: initiative_profile'
      ].join('\\n'),
      'utf8'
    );

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /initiative.*profileId.*initiative_profile/i
    );
  });

  it('rejects rest completion recoveries that reference unknown recoveries', () => {
    const systemDir = fileURLToPath(new URL('../../systems/example-fantasy/0.2.0/', import.meta.url));
    const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-loader-'));
    const moduleRoot = path.join(rootDir, 'system');

    cpSync(systemDir, moduleRoot, { recursive: true });
    writeFileSync(
      path.join(moduleRoot, 'cadence', 'definitions.yaml'),
      [
        'initiative:',
        '  mode: manual',
        '  ties: stable',
        'counters:',
        '  - id: round',
        'restKinds:',
        '  - id: breather',
        '    completionRecoveries:',
        '      - missing_recovery'
      ].join('\\n'),
      'utf8'
    );

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /completionRecoveries.*missing_recovery/i
    );
  });

  it('rejects step_count effect durations that reference missing cadence counters', () => {
    const systemDir = fileURLToPath(new URL('../../systems/example-fantasy/0.2.0/', import.meta.url));
    const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-loader-'));
    const moduleRoot = path.join(rootDir, 'system');

    cpSync(systemDir, moduleRoot, { recursive: true });
    writeFileSync(
      path.join(moduleRoot, 'schema', 'effects.yaml'),
      [
        'effects:',
        '  - id: watchful_focus',
        '    visibility: public',
        '    exclusiveBehavior: reject',
        '    duration:',
        '      kind: step_count',
        '      counter: exchange',
        '      amount: 10'
      ].join('\\n'),
      'utf8'
    );

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /step_count.*exchange/i
    );
  });

  it('rejects duplicate rule ids across the module rules collection', () => {
    const moduleRoot = createModuleRoot({
      rulesPaths: ['rules/ability_checks.yaml', 'rules/initiative.yaml']
    });

    writeFileSync(
      path.join(moduleRoot, 'rules', 'initiative.yaml'),
      [
        'id: ability_checks',
        'title: Initiative',
        'text: Roll initiative at the start of combat.'
      ].join('\\n'),
      'utf8'
    );

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /duplicate rule id/i
    );
  });
```

- [ ] **Step 2: Run the targeted tests to verify they fail**

Run:

```bash
npm test -- tests/cadence/definition-loader.test.ts tests/modules/module-loader.test.ts
```

Expected:

- FAIL because cadence duplicate-id checks and cross-file integrity checks do not
  exist yet

- [ ] **Step 3: Add file-local cadence duplicate checks**

Modify `src/cadence/definition-loader.ts`:

```ts
import fs from 'node:fs';
import YAML from 'yaml';
import {
  cadenceDefinitionsDocumentSchema,
  type CadenceDefinitionsDocument
} from './types.js';

function assertUniqueCadenceIds(
  values: Array<{ id: string }>,
  label: 'counter' | 'action slot' | 'travel pace' | 'rest kind'
) {
  const seen = new Set<string>();

  for (const value of values) {
    if (seen.has(value.id)) {
      throw new Error(`Invalid cadence definitions: duplicate cadence ${label} id "${value.id}"`);
    }

    seen.add(value.id);
  }
}

export function loadCadenceDefinitions(filePath: string): CadenceDefinitionsDocument {
  const parsed = YAML.parse(fs.readFileSync(filePath, 'utf8'));
  const definitions = cadenceDefinitionsDocumentSchema.parse(parsed);

  assertUniqueCadenceIds(definitions.counters, 'counter');
  assertUniqueCadenceIds(definitions.actionSlots, 'action slot');
  assertUniqueCadenceIds(definitions.travelPaces, 'travel pace');
  assertUniqueCadenceIds(definitions.restKinds, 'rest kind');

  return definitions;
}
```

- [ ] **Step 4: Add cross-file integrity checks to the shared validation pipeline**

Modify `src/modules/validation.ts`:

```ts
function pushError(
  diagnostics: ModuleDiagnostic[],
  code: string,
  message: string,
  file?: string,
  path?: string
) {
  diagnostics.push({
    severity: 'error',
    code,
    message,
    ...(file ? { file } : {}),
    ...(path ? { path } : {})
  });
}

function validateLoadedModuleIntegrity(module: LoadedSystemModule, diagnostics: ModuleDiagnostic[]) {
  const resolutionProfileIds = new Set(module.resolution?.profiles.map((profile) => profile.id) ?? []);
  const cadenceCounterIds = new Set(module.cadence?.definitions.counters.map((counter) => counter.id) ?? []);
  const recoveryIds = new Set(module.resources.recoveries.map((recovery) => recovery.id));
  const seenRuleIds = new Set<string>();

  const initiative = module.cadence?.definitions.initiative;
  if (initiative?.mode === 'profile' && initiative.profileId && !resolutionProfileIds.has(initiative.profileId)) {
    pushError(
      diagnostics,
      'module.cadence_initiative_profile_missing',
      `cadence initiative profileId "${initiative.profileId}" does not match a loaded resolution profile`,
      module.cadence?.definitionsPath,
      'initiative.profileId'
    );
  }

  for (const [index, restKind] of (module.cadence?.definitions.restKinds ?? []).entries()) {
    for (const [recoveryIndex, recoveryId] of restKind.completionRecoveries.entries()) {
      if (!recoveryIds.has(recoveryId)) {
        pushError(
          diagnostics,
          'module.unknown_completion_recovery',
          `rest kind "${restKind.id}" references unknown recovery "${recoveryId}"`,
          module.cadence?.definitionsPath,
          `restKinds[${index}].completionRecoveries[${recoveryIndex}]`
        );
      }
    }
  }

  for (const [index, effect] of module.effects.effects.entries()) {
    if (effect.duration.kind === 'step_count' && !cadenceCounterIds.has(effect.duration.counter)) {
      pushError(
        diagnostics,
        'module.unknown_effect_counter',
        `effect "${effect.id}" references unknown cadence counter "${effect.duration.counter}"`,
        module.rootDir,
        `effects[${index}].duration.counter`
      );
    }
  }

  for (const [index, rule] of module.rules.entries()) {
    if (seenRuleIds.has(rule.id)) {
      pushError(
        diagnostics,
        'module.duplicate_rule_id',
        `duplicate rule id "${rule.id}" in module rules`,
        module.rootDir,
        `rules[${index}].id`
      );
      continue;
    }

    seenRuleIds.add(rule.id);
  }
}
```

Call `validateLoadedModuleIntegrity(module, diagnostics)` before returning a
checked module result.

- [ ] **Step 5: Run the tests to verify the new integrity checks**

Run:

```bash
npm test -- tests/cadence/definition-loader.test.ts tests/modules/module-loader.test.ts tests/rules/rules-service.test.ts
```

Expected:

- all three suites PASS
- `tests/rules/rules-service.test.ts` still PASS because duplicate rule ids are
  now rejected even earlier than indexing

- [ ] **Step 6: Commit**

Run:

```bash
git add src/cadence/definition-loader.ts src/modules/validation.ts tests/cadence/definition-loader.test.ts tests/modules/module-loader.test.ts
git commit -m "feat: validate module pack integrity"
```

## Task 4: Add Authoring-Only `examples/` Support And A Shared Execution Harness

**Files:**
- Create: `src/modules/examples.ts`
- Create: `tests/modules/examples.test.ts`
- Modify: `tests/modules/module-check.test.ts`

- [ ] **Step 1: Write the failing tests for authoring-only examples**

Create `tests/modules/examples.test.ts`:

```ts
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadSystemModule } from '../../src/modules/module-loader.js';
import {
  loadModuleExamples,
  runModuleExamples
} from '../../src/modules/examples.js';

describe('module examples', () => {
  it('loads authoring-only examples without changing the runtime manifest contract', async () => {
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );
    const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-examples-'));
    const examplesDir = path.join(rootDir, 'examples');

    mkdirSync(examplesDir, { recursive: true });
    writeFileSync(
      path.join(examplesDir, 'passive_watch.yaml'),
      [
        'id: passive_watch',
        'kind: resolution',
        'ruleIds:',
        '  - ability_checks',
        'characters:',
        '  - id: scout_1',
        '    role: actor',
        '    moduleSheet:',
        '      identity:',
        '        name: Nim',
        '        archetype: Scout',
        '      narrative:',
        '        origin: Road camp',
        '      mechanics:',
        '        core:',
        '          focus: awareness',
        '    derivedCache:',
        '      checks:',
        '        stealth:',
        '          total: 5',
        '          passive: 15',
        'request:',
        '  method: check',
        '  payload:',
        '    profileId: stealth',
        '    actorCharacterId: scout_1',
        '    actor:',
        '      source: passive',
        '      reasonCode: passive_threshold_met',
        '    target:',
        '      kind: dc',
        '      value: 14',
        '      visibility: hidden',
        'expect:',
        '  classification: success',
        '  total: 15',
        '  reasonCode: passive_threshold_met'
      ].join('\\n'),
      'utf8'
    );

    const examples = loadModuleExamples(examplesDir);
    const results = await runModuleExamples(system, examplesDir, examples);

    expect(examples).toHaveLength(1);
    expect(results).toEqual([
      expect.objectContaining({
        id: 'passive_watch',
        ok: true
      })
    ]);
  });

  it('rejects unsupported example kinds', () => {
    const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-examples-'));
    const examplesDir = path.join(rootDir, 'examples');

    mkdirSync(examplesDir, { recursive: true });
    writeFileSync(
      path.join(examplesDir, 'unsupported.yaml'),
      [
        'id: unsupported',
        'kind: action',
        'expect: {}'
      ].join('\\n'),
      'utf8'
    );

    expect(() => loadModuleExamples(examplesDir)).toThrowError(/Invalid enum value/);
  });
});
```

Append this case to `tests/modules/module-check.test.ts`:

```ts
  it('keeps examples authoring-only and outside module.yaml', () => {
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );

    expect(system).not.toHaveProperty('examples');
  });
```

- [ ] **Step 2: Run the targeted tests to verify they fail**

Run:

```bash
npm test -- tests/modules/examples.test.ts tests/modules/module-check.test.ts
```

Expected:

- FAIL because `src/modules/examples.ts` does not exist yet

- [ ] **Step 3: Implement the example loader and dispatcher using real existing services**

Create `src/modules/examples.ts`:

```ts
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { z } from 'zod';
import { createDatabase, runMigrations } from '../db/database.js';
import { createCampaignRepository } from '../db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../db/repositories/character-repository.js';
import { createCharacterEffectRepository } from '../db/repositories/character-effect-repository.js';
import { createCharacterResourceRepository } from '../db/repositories/character-resource-repository.js';
import { createCadenceStateRepository } from '../db/repositories/cadence-state-repository.js';
import { createProgressionRepository } from '../db/repositories/progression-repository.js';
import { createSessionRepository } from '../db/repositories/session-repository.js';
import { createTurnRepository } from '../db/repositories/turn-repository.js';
import { createCharacterSchemaValidator } from '../characters/schema-validator.js';
import { createEventLog } from '../memory/event-log.js';
import { createResolutionService } from '../resolution/service.js';
import { createCharacterStateProjectionService } from '../character-state/projection-service.js';
import { createResourceStateService } from '../character-state/resource-state-service.js';
import { createEffectStateService } from '../character-state/effect-state-service.js';
import { createRecoveryService } from '../character-state/recovery-service.js';
import { createCadenceProjector } from '../cadence/projector.js';
import { createCadenceService } from '../cadence/service.js';
import type { LoadedSystemModule } from './types.js';

const exampleKindSchema = z.enum([
  'character',
  'resolution',
  'resource',
  'effect',
  'recovery',
  'cadence'
]);

const exampleCharacterSchema = z.object({
  id: z.string().min(1),
  role: z.enum(['actor', 'opponent']).default('actor'),
  moduleSheet: z.record(z.string(), z.unknown()),
  // Temporary current-platform seam for examples only. This is not a promise
  // of a future universal derived-value engine.
  derivedCache: z.record(z.string(), z.unknown()).default({})
}).strict();

const moduleExampleSchema = z.object({
  id: z.string().min(1),
  kind: exampleKindSchema,
  ruleIds: z.array(z.string().min(1)).default([]),
  characters: z.array(exampleCharacterSchema).default([]),
  request: z.record(z.string(), z.unknown()).default({}),
  expect: z.record(z.string(), z.unknown())
}).strict();

export type ModuleExample = z.infer<typeof moduleExampleSchema>;

export function loadModuleExamples(examplesDir: string): ModuleExample[] {
  if (!fs.existsSync(examplesDir)) {
    return [];
  }

  return fs.readdirSync(examplesDir)
    .filter((fileName) => fileName.endsWith('.yaml'))
    .map((fileName) => {
      const parsed = YAML.parse(fs.readFileSync(path.join(examplesDir, fileName), 'utf8'));
      return moduleExampleSchema.parse(parsed);
    });
}

function createExampleRuntime(system: LoadedSystemModule, characters: ModuleExample['characters']) {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const characterRepo = createCharacterRepository(db);
  const resourceRepo = createCharacterResourceRepository(db);
  const effectRepo = createCharacterEffectRepository(db);
  const cadenceState = createCadenceStateRepository(db);
  const progression = createProgressionRepository(db);
  const sessions = createSessionRepository(db);
  const turns = createTurnRepository(db);
  const eventLog = createEventLog(db);
  const campaignId = campaigns.create({
    name: 'Module Example Campaign',
    playMode: 'solo',
    systemModuleId: system.id,
    systemModuleVersion: system.version,
    activePolicyVersion: 1
  });
  const sessionId = sessions.create({
    campaignId,
    title: 'Module Example Session'
  });
  const turn = turns.start({
    sessionId,
    policyVersionId: 1
  });

  for (const character of characters) {
    characterRepo.upsert({
      id: character.id,
      campaignId,
      systemModuleId: system.id,
      systemModuleVersion: system.version,
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: character.moduleSheet,
      derivedCache: character.derivedCache
    });
  }

  const characterSchemaValidator = createCharacterSchemaValidator(system.character.schemaPath);

  const projectionService = createCharacterStateProjectionService({
    resourceRepo,
    effectRepo,
    resources: system.resources,
    effects: system.effects
  });
  const resourceService = createResourceStateService({
    resourceRepo,
    resources: system.resources.resources
  });
  const effectService = createEffectStateService({
    effectRepo,
    effectDefinitions: system.effects.effects
  });
  const recoveryService = createRecoveryService({
    recoveries: system.resources.recoveries,
    resourceDefinitions: system.resources.resources,
    effectDefinitions: system.effects.effects,
    resourceService,
    effectService,
    transaction: <T>(work: () => T) => db.transaction(work)()
  });
  const cadenceDefinitions = system.cadence?.definitions ?? {
    initiative: undefined,
    counters: [],
    actionSlots: [],
    travelPaces: [],
    restKinds: []
  };
  const cadenceProjector = createCadenceProjector({
    state: cadenceState,
    cadenceDefinitions
  });
  const cadenceService = createCadenceService({
    sessionId,
    progression,
    cadenceState,
    projector: cadenceProjector,
    cadenceDefinitions,
    eventLog,
    listCharacterIds: () => characters.map((character) => character.id),
    effectService,
    recoveryService,
    getEventMetadata: () => ({
      turnId: turn.id,
      policyVersionId: 1
    }),
    transaction: <T>(work: () => T) => db.transaction(work)()
  });
  const resolutionService = createResolutionService({
    profiles: system.resolution?.profiles ?? [],
    getCharacter: (id) => characterRepo.get(id)
  });

  return {
    characterSchemaValidator,
    projectionService,
    resolutionService,
    resourceService,
    effectService,
    recoveryService,
    cadenceService,
    characterRepo
  };
}

function matchesExpectedFields(
  actual: Record<string, unknown>,
  expected: Record<string, unknown>
) {
  return Object.entries(expected).every(
    ([key, value]) => JSON.stringify(actual[key]) === JSON.stringify(value)
  );
}

export async function runModuleExamples(
  system: LoadedSystemModule,
  examplesDir: string,
  examples = loadModuleExamples(examplesDir)
) {
  return Promise.all(examples.map(async (example) => {
    const runtime = createExampleRuntime(system, example.characters);

    for (const character of example.characters) {
      const record = runtime.characterRepo.get(character.id);
      if (record) {
        runtime.projectionService.reconcileCharacterState({
          character: record,
          trigger: 'startup'
        });
      }
    }

    switch (example.kind) {
      case 'character': {
        const characterId = String(
          example.request.characterId ?? example.characters[0]?.id ?? ''
        );
        const record = runtime.characterRepo.get(characterId);

        if (!record) {
          throw new Error(`Example character not found: ${characterId}`);
        }

        const validated = runtime.characterSchemaValidator.validate(record.moduleSheet);

        return {
          id: example.id,
          ok: matchesExpectedFields(validated as Record<string, unknown>, example.expect)
        };
      }
      case 'resolution': {
        const method = String(example.request.method);
        const payload = example.request.payload as Record<string, unknown>;
        const result =
          method === 'check'
            ? runtime.resolutionService.resolveCheck(payload as never)
            : method === 'save'
              ? runtime.resolutionService.resolveSave(payload as never)
              : method === 'attack'
                ? runtime.resolutionService.resolveAttack(payload as never)
                : runtime.resolutionService.resolveContest(payload as never);

        return {
          id: example.id,
          ok: matchesExpectedFields(result as Record<string, unknown>, example.expect)
        };
      }
      case 'resource': {
        const method = String(example.request.method);
        const payload = example.request.payload as {
          characterId: string;
          resourceId: string;
          amount?: number;
          value?: number;
          reasonCode: string;
        };
        const result =
          method === 'spend'
            ? runtime.resourceService.spendResource({
                characterId: payload.characterId,
                resourceId: payload.resourceId,
                amount: Number(payload.amount),
                reasonCode: payload.reasonCode
              })
            : method === 'restore'
              ? runtime.resourceService.restoreResource({
                  characterId: payload.characterId,
                  resourceId: payload.resourceId,
                  amount: Number(payload.amount),
                  reasonCode: payload.reasonCode
                })
              : runtime.resourceService.setResourceValue({
                  characterId: payload.characterId,
                  resourceId: payload.resourceId,
                  value: Number(payload.value),
                  reasonCode: payload.reasonCode
                });

        return {
          id: example.id,
          ok: matchesExpectedFields(result as Record<string, unknown>, example.expect)
        };
      }
      case 'effect': {
        const method = String(example.request.method);
        const payload = example.request.payload as {
          characterId?: string;
          effectId?: string;
          effectStateId?: string;
          reasonCode: string;
          state?: Record<string, unknown>;
        };
        const result =
          method === 'remove'
            ? runtime.effectService.removeEffect({
                effectStateId: String(payload.effectStateId),
                reasonCode: payload.reasonCode
              })
            : runtime.effectService.applyEffect({
                characterId: String(payload.characterId),
                effectId: String(payload.effectId),
                reasonCode: payload.reasonCode,
                state: payload.state
              });

        return {
          id: example.id,
          ok: matchesExpectedFields(result as Record<string, unknown>, example.expect)
        };
      }
      case 'recovery': {
        const payload = example.request.payload as {
          characterId: string;
          recoveryId: string;
          context: unknown;
          reasonCode: string;
        };
        const result = runtime.recoveryService.applyRecovery(payload);

        return {
          id: example.id,
          ok: matchesExpectedFields(result as Record<string, unknown>, example.expect)
        };
      }
      case 'cadence': {
        const result = await runtime.cadenceService.execute(example.request.command as never);

        return {
          id: example.id,
          ok: matchesExpectedFields(result as Record<string, unknown>, example.expect)
        };
      }
      default: {
        const _never: never = example.kind;
        throw new Error(`Unsupported example kind: ${String(_never)}`);
      }
    }
  }));
}
```

- [ ] **Step 4: Extend the module-check integration test so examples stay authoring-only**

Modify `tests/modules/module-check.test.ts` to keep the authoring/runtime split
explicit:

```ts
  it('keeps examples authoring-only and outside module.yaml', () => {
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );

    expect(system).not.toHaveProperty('examples');
  });
```

- [ ] **Step 5: Run the example tests**

Run:

```bash
npm test -- tests/modules/examples.test.ts tests/modules/module-check.test.ts tests/characters/schema-validator.test.ts tests/resolution/service.test.ts tests/character-state/resource-state-service.test.ts tests/character-state/effect-state-service.test.ts tests/character-state/recovery-service.test.ts tests/cadence/service.test.ts
```

Expected:

- all listed suites PASS
- the new example runner works against the real existing character, resolution,
  resource, effect, recovery, and cadence services
- `loadSystemModule(...)` still has no `examples` runtime property

- [ ] **Step 6: Commit**

Run:

```bash
git add src/modules/examples.ts tests/modules/examples.test.ts tests/modules/module-check.test.ts
git commit -m "feat: add authoring-only module examples"
```

## Task 5: Add The Richer Non-D&D Reference Pack And Update Docs

**Files:**
- Create: `systems/reference-adventure/0.1.0/module.yaml`
- Create: `systems/reference-adventure/0.1.0/schema/character.yaml`
- Create: `systems/reference-adventure/0.1.0/schema/resources.yaml`
- Create: `systems/reference-adventure/0.1.0/schema/effects.yaml`
- Create: `systems/reference-adventure/0.1.0/creation/character.yaml`
- Create: `systems/reference-adventure/0.1.0/resolution/profiles.yaml`
- Create: `systems/reference-adventure/0.1.0/cadence/definitions.yaml`
- Create: `systems/reference-adventure/0.1.0/rules/awareness.yaml`
- Create: `systems/reference-adventure/0.1.0/rules/expedition.yaml`
- Create: `systems/reference-adventure/0.1.0/prompts/en/gm_contract.md`
- Create: `systems/reference-adventure/0.1.0/prompts/en/gm_narration.md`
- Create: `systems/reference-adventure/0.1.0/prompts/en/rules_rulings.md`
- Create: `systems/reference-adventure/0.1.0/examples/passive_watch.yaml`
- Create: `systems/reference-adventure/0.1.0/examples/resource_spend.yaml`
- Create: `systems/reference-adventure/0.1.0/examples/effect_cycle.yaml`
- Create: `systems/reference-adventure/0.1.0/examples/recovery_breather.yaml`
- Create: `systems/reference-adventure/0.1.0/examples/cadence_combat.yaml`
- Create: `systems/reference-adventure/0.1.0/examples/character_valid.yaml`
- Create: `systems/reference-adventure/0.1.0/README.md`
- Modify: `README.md`
- Modify: `docs/current-state.md`
- Modify: `docs/platform-readiness-epics.md`
- Modify: `systems/README.md`
- Modify: `tests/modules/examples.test.ts`
- Modify: `tests/modules/module-check.test.ts`

- [ ] **Step 1: Write the failing integration test for the richer reference pack**

Append this case to `tests/modules/module-check.test.ts`:

```ts
  it('passes shared validation for the richer reference module', () => {
    const [result] = checkInstalledModules(
      new URL('../../systems/', import.meta.url),
      { systemId: 'reference-adventure', version: '0.1.0' }
    );

    expect(result).toBeDefined();
    expect(result?.diagnostics).toEqual([]);
    expect(result?.module).toMatchObject({
      id: 'reference-adventure',
      version: '0.1.0'
    });
  });
```

Append this case to `tests/modules/examples.test.ts`:

```ts
  it('runs all six approved example kinds from the richer reference module', async () => {
    const system = loadSystemModule(
      new URL('../../systems/reference-adventure/0.1.0/', import.meta.url)
    );
    const examplesDir = fileURLToPath(
      new URL('../../systems/reference-adventure/0.1.0/examples/', import.meta.url)
    );
    const examples = loadModuleExamples(examplesDir);
    const results = await runModuleExamples(system, examplesDir, examples);

    expect(examples.map((example) => example.kind).sort()).toEqual([
      'cadence',
      'character',
      'effect',
      'recovery',
      'resolution',
      'resource'
    ]);
    expect(results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'passive_watch', ok: true }),
        expect.objectContaining({ id: 'resource_spend', ok: true }),
        expect.objectContaining({ id: 'effect_cycle', ok: true }),
        expect.objectContaining({ id: 'recovery_breather', ok: true }),
        expect.objectContaining({ id: 'cadence_combat', ok: true }),
        expect.objectContaining({ id: 'character_valid', ok: true })
      ])
    );
  });
```

- [ ] **Step 2: Run the targeted test to verify it fails**

Run:

```bash
npm test -- tests/modules/module-check.test.ts tests/modules/examples.test.ts
```

Expected:

- FAIL because `systems/reference-adventure/0.1.0/` does not exist yet and the
  richer example suite has nothing to load

- [ ] **Step 3: Create the richer non-D&D reference pack**

Create `systems/reference-adventure/0.1.0/module.yaml`:

```yaml
id: reference-adventure
version: 0.1.0
displayName: Reference Adventure
engineVersion: 1
defaultLocale: en
supportedLocales:
  - en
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
resolution:
  profiles: resolution/profiles.yaml
cadence:
  definitions: cadence/definitions.yaml
rules:
  - rules/awareness.yaml
  - rules/expedition.yaml
prompts:
  root: prompts
extensions:
  mode: declarative
```

Create `systems/reference-adventure/0.1.0/schema/character.yaml`:

```yaml
type: object
required:
  - identity
  - narrative
  - mechanics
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
  mechanics:
    type: object
    required:
      - core
    properties:
      core:
        type: object
        additionalProperties: true
```

Create `systems/reference-adventure/0.1.0/schema/resources.yaml`:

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
  - id: focus
    visibility: owner_audit
    initialValue:
      kind: character_pointer
      source: derived_cache
      path: /caps/focusCurrent
      default: 1
    maxValue:
      kind: character_pointer
      source: derived_cache
      path: /caps/focusMax
      default: 3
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
      - resourceId: focus
        mode: restore_by_amount
        amount: 1
```

Create `systems/reference-adventure/0.1.0/schema/effects.yaml`:

```yaml
effects:
  - id: watchful_focus
    visibility: public
    exclusiveSlotKey: focus
    exclusiveBehavior: supersede
    duration:
      kind: step_count
      counter: exchange
      amount: 2
  - id: expedition_fatigue
    visibility: gm_hidden
    exclusiveBehavior: reject
    duration:
      kind: until_recovery
      recoveryId: breather
  - id: signal_mark
    visibility: owner_audit
    exclusiveBehavior: reject
    duration:
      kind: elapsed_time
      unit: minute
      amount: 30
```

Create `systems/reference-adventure/0.1.0/creation/character.yaml`:

```yaml
type: prompt_assisted
steps:
  - id: archetype
    prompt: Ask what sort of expedition specialist the player wants to be.
    target: /identity/archetype
    options:
      - id: lookout
        label: Lookout
        apply:
          - op: set
            path: /identity/archetype
            value: Lookout
          - op: set
            path: /mechanics/core/focus
            value: awareness
  - id: origin
    prompt: Ask where the character learned expedition work.
    target: /narrative/origin
```

Create `systems/reference-adventure/0.1.0/resolution/profiles.yaml`:

```yaml
profiles:
  - id: vigilance
    kind: check
    modifier:
      terms:
        - label: Vigilance total
          source: derived_cache
          scope: actor
          path: /checks/vigilance/total
    passive:
      terms:
        - label: Passive vigilance
          source: derived_cache
          scope: actor
          path: /checks/vigilance/passive
  - id: grit_save
    kind: save
    modifier:
      terms:
        - label: Grit save
          source: derived_cache
          scope: actor
          path: /saves/grit/total
  - id: blade_attack
    kind: attack
    modifier:
      terms:
        - label: Blade hit bonus
          source: derived_cache
          scope: actor
          path: /attacks/blade/hit_bonus
    target:
      label: Guard
      targetKind: armor_class
      source: derived_cache
      scope: opponent
      path: /defense/armor_class
  - id: scramble_contest
    kind: contest
    actorModifier:
      terms:
        - label: Scramble total
          source: derived_cache
          scope: actor
          path: /checks/scramble/total
    opponentModifier:
      terms:
        - label: Pursuit total
          source: derived_cache
          scope: opponent
          path: /checks/pursuit/total
    ties: opponent_wins
  - id: initiative_awareness
    kind: check
    modifier:
      terms:
        - label: Initiative awareness
          source: derived_cache
          scope: actor
          path: /initiative/total
```

Create `systems/reference-adventure/0.1.0/cadence/definitions.yaml`:

```yaml
initiative:
  mode: profile
  profileId: initiative_awareness
  ties: stable
counters:
  - id: exchange
  - id: round
actionSlots:
  - id: main
    refreshOn:
      - turn_started
  - id: response
    refreshOn:
      - round_advanced
travelPaces:
  - id: steady
  - id: cautious
restKinds:
  - id: breather
    completionRecoveries:
      - breather
```

Create the two rules files:

```yaml
# systems/reference-adventure/0.1.0/rules/awareness.yaml
id: awareness
title: Awareness
text: Use vigilance when the expedition notices danger, clues, or shifting ground.
```

```yaml
# systems/reference-adventure/0.1.0/rules/expedition.yaml
id: expedition
title: Expedition Rhythm
text: Exchanges model short bursts of danger, while breather rests restore steadiness after ten uninterrupted minutes.
```

Create the prompt files:

```md
<!-- systems/reference-adventure/0.1.0/prompts/en/gm_contract.md -->
Use deterministic tools for every durable state change, rules lookup, and mechanical ruling.
```

```md
<!-- systems/reference-adventure/0.1.0/prompts/en/gm_narration.md -->
Keep the expedition tone grounded, alert, and practical rather than heroic by default.
```

```md
<!-- systems/reference-adventure/0.1.0/prompts/en/rules_rulings.md -->
Apply written rules first. If a ruling is needed, keep it narrow and consistent with the current module.
```

Create the authoring-only examples:

```yaml
# systems/reference-adventure/0.1.0/examples/passive_watch.yaml
id: passive_watch
kind: resolution
ruleIds:
  - awareness
characters:
  - id: lookout_1
    role: actor
    moduleSheet:
      identity:
        name: Teren
        archetype: Lookout
      narrative:
        origin: Cliff caravans
      mechanics:
        core:
          focus: awareness
    derivedCache:
      checks:
        vigilance:
          total: 5
          passive: 15
request:
  method: check
  payload:
    profileId: vigilance
    actorCharacterId: lookout_1
    actor:
      source: passive
      reasonCode: passive_threshold_met
    target:
      kind: dc
      value: 14
      visibility: hidden
expect:
  classification: success
  total: 15
  reasonCode: passive_threshold_met
```

```yaml
# systems/reference-adventure/0.1.0/examples/resource_spend.yaml
id: resource_spend
kind: resource
characters:
  - id: lookout_1
    role: actor
    moduleSheet:
      identity:
        name: Teren
        archetype: Lookout
      narrative:
        origin: Cliff caravans
      mechanics:
        core:
          focus: awareness
    derivedCache:
      caps:
        focusCurrent: 2
        focusMax: 3
request:
  method: spend
  payload:
    characterId: lookout_1
    resourceId: stamina
    amount: 2
    reasonCode: push_onward
expect:
  resourceId: stamina
  changeKind: spent
```

```yaml
# systems/reference-adventure/0.1.0/examples/effect_cycle.yaml
id: effect_cycle
kind: effect
characters:
  - id: lookout_1
    role: actor
    moduleSheet:
      identity:
        name: Teren
        archetype: Lookout
      narrative:
        origin: Cliff caravans
      mechanics:
        core:
          focus: awareness
request:
  method: apply
  payload:
    characterId: lookout_1
    effectId: watchful_focus
    reasonCode: steady_observation
expect:
  effectId: watchful_focus
  changeKind: applied
```

```yaml
# systems/reference-adventure/0.1.0/examples/recovery_breather.yaml
id: recovery_breather
kind: recovery
characters:
  - id: lookout_1
    role: actor
    moduleSheet:
      identity:
        name: Teren
        archetype: Lookout
      narrative:
        origin: Cliff caravans
      mechanics:
        core:
          focus: awareness
    derivedCache:
      caps:
        focusCurrent: 1
        focusMax: 3
request:
  method: apply
  payload:
    characterId: lookout_1
    recoveryId: breather
    context:
      elapsed:
        unit: minute
        amount: 10
      interrupted: false
    reasonCode: short_pause
expect:
  recoveryId: breather
  reasonCode: short_pause
```

```yaml
# systems/reference-adventure/0.1.0/examples/cadence_combat.yaml
id: cadence_combat
kind: cadence
characters:
  - id: lookout_1
    role: actor
    moduleSheet:
      identity:
        name: Teren
        archetype: Lookout
      narrative:
        origin: Cliff caravans
      mechanics:
        core:
          focus: awareness
    derivedCache:
      initiative:
        total: 3
request:
  method: start_combat
  payload:
    kind: start_combat
    encounterId: enc_1
    counterKey: exchange
    combatants:
      - combatantId: lookout_1
        displayName: Teren
        characterId: lookout_1
    initiativeOrder:
      - combatantId: lookout_1
        rank: 1
        score: 13
    activeCombatantId: lookout_1
expect:
  ok: true
```

```yaml
# systems/reference-adventure/0.1.0/examples/character_valid.yaml
id: character_valid
kind: character
ruleIds: []
characters: []
request:
  sheet:
    identity:
      name: Teren
      archetype: Lookout
    narrative:
      origin: Cliff caravans
    mechanics:
      core:
        focus: awareness
expect:
  valid: true
```

Create `systems/reference-adventure/0.1.0/README.md`:

```md
# Reference Adventure

This module is the practical Epic 9 reference pack.

- It is not a D&D starter pack.
- It demonstrates how the shipped runtime primitives fit together.
- Its `examples/` directory is authoring-only and not part of `module.yaml`.
- Its use of `derivedCache` in examples is a temporary current-platform seam for
  validation and testing, not a promise of a future universal derived engine.
```

- [ ] **Step 4: Update the top-level docs for the new authoring workflow**

Modify `README.md`:

```md
## Commands

- `npm install`
- `npm run dev`
- `npm run module:check -- example-fantasy@0.2.0`
- `npm test`
- `npm run check`
```

Modify `systems/README.md`:

```md
## V1 Contract

In `v1`, system modules are declarative and file-backed.

They may contain:

- manifest metadata in `module.yaml`
- schema files
- rule files
- locale-aware prompt fragments
- authoring-only `examples/` used by Epic 9 validation and tests

They may not contain:

- arbitrary executable plugin code
- direct runtime mutations outside the core app
- executable `actions/*.yaml`

`examples/` are not part of the runtime manifest contract and are ignored by
normal runtime boot.
```

Modify `docs/current-state.md`:

```md
### System Module Support

- versioned modules in `systems/<system-id>/<version>/`
- declarative module loading and validation
- author-facing `npm run module:check -- ...`
- authoring-only module examples executed against real existing primitives
- example system: `systems/example-fantasy/0.2.0/`
- richer reference pack: `systems/reference-adventure/0.1.0/`
```

Modify `docs/platform-readiness-epics.md`:

```md
## Epic 9: Module Authoring Support

Status: done
```

- [ ] **Step 5: Run the validation command and the affected tests**

Run:

```bash
npm test -- tests/modules/module-check.test.ts tests/modules/examples.test.ts tests/modules/module-loader.test.ts
npm run module:check -- reference-adventure@0.1.0
npm run check
```

Expected:

- all three targeted test suites PASS
- `npm run module:check -- reference-adventure@0.1.0` prints `OK reference-adventure@0.1.0`
- `npm run check` PASS

- [ ] **Step 6: Run the full verification gate**

Run:

```bash
npm run check
npm test
```

Expected:

- `npm run check`: PASS
- `npm test`: PASS

- [ ] **Step 7: Commit**

Run:

```bash
git add README.md docs/current-state.md docs/platform-readiness-epics.md systems/README.md systems/reference-adventure/0.1.0 tests/modules/module-check.test.ts tests/modules/examples.test.ts
git commit -m "feat: add module authoring support"
```
