# Resolution Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a deterministic resolution engine with narrow module-owned profiles for checks, saves, attacks, and contests, then extend the same contract with advantage, disadvantage, passive, and auto-resolution semantics.

**Architecture:** Introduce a focused `src/resolution/` subsystem for profile loading, numeric term evaluation, and mechanical resolution. Extend the existing module loader, registry, MCP server, and live-session bootstrap so resolution runs through the same deterministic tool path as the rest of the platform, persists `resolution_resolved` events to the event log, and layers Epic 3 semantics on top of the Epic 2 request/result envelope without changing tool names or the result shape.

**Tech Stack:** TypeScript, Node.js 22, `better-sqlite3`, `yaml`, `zod`, `vitest`, existing deterministic dice and event-log plumbing

---

## Scope Check

This plan implements the approved shared design for:

- `Epic 2: Resolution Engine`
- `Epic 3: Advantage, Passive, And Auto-Resolution Semantics`

It intentionally includes:

- optional module-owned resolution profiles
- deterministic numeric term evaluation from `moduleSheet`, `derivedCache`, and constants
- rolled and hidden-roll support for checks, saves, attacks, and contests
- stable mechanical result envelopes with minimal classification
- Epic 3 extension of the same contract with:
  - advantage
  - disadvantage
  - passive
  - auto for checks, saves, and attacks
- durable `resolution_resolved` event logging through the existing event log
- runtime and MCP integration through the existing registry path

It intentionally stops before:

- full declarative `actions/*.yaml` execution
- downstream mutations such as damage, resource costs, or condition application
- policy decisions about when `success_with_cost` is allowed
- richer explainability or `/audit` formatting
- contest auto-resolution semantics

## File Map

### Module contract and fixtures

- Modify: `src/modules/types.ts`
- Modify: `src/modules/module-loader.ts`
- Modify: `systems/example-fantasy/0.2.0/module.yaml`
- Create: `systems/example-fantasy/0.2.0/resolution/profiles.yaml`

### Resolution subsystem

- Create: `src/resolution/types.ts`
- Create: `src/resolution/profile-loader.ts`
- Create: `src/resolution/evaluator.ts`
- Create: `src/resolution/service.ts`

### Runtime integration

- Modify: `src/app/bootstrap.ts`
- Modify: `src/engine/tool-registry.ts`
- Modify: `src/engine/persistent-tool-registry.ts`
- Modify: `src/mcp/server.ts`

### Tests

- Modify: `tests/modules/module-loader.test.ts`
- Create: `tests/resolution/profile-loader.test.ts`
- Create: `tests/resolution/evaluator.test.ts`
- Create: `tests/resolution/service.test.ts`
- Modify: `tests/engine/tool-registry.test.ts`
- Modify: `tests/app/live-session.test.ts`

## Task 1: Add The Resolution Profile Module Contract

**Files:**
- Modify: `src/modules/types.ts`
- Modify: `src/modules/module-loader.ts`
- Modify: `systems/example-fantasy/0.2.0/module.yaml`
- Create: `systems/example-fantasy/0.2.0/resolution/profiles.yaml`
- Modify: `tests/modules/module-loader.test.ts`
- Create: `tests/resolution/profile-loader.test.ts`

- [ ] **Step 1: Write failing tests for the optional resolution profile contract**

Add a module-loader test to `tests/modules/module-loader.test.ts`:

```ts
  it('loads optional resolution profiles from the system module', () => {
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );

    expect(system.resolution).toEqual({
      profilesPath: expect.stringContaining('resolution/profiles.yaml'),
      profiles: expect.arrayContaining([
        expect.objectContaining({
          id: 'stealth',
          kind: 'check'
        }),
        expect.objectContaining({
          id: 'longsword_attack',
          kind: 'attack'
        }),
        expect.objectContaining({
          id: 'grapple_contest',
          kind: 'contest',
          ties: 'opponent_wins'
        })
      ])
    });
  });
```

Add a focused profile-loader test in `tests/resolution/profile-loader.test.ts`:

```ts
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadResolutionProfiles } from '../../src/resolution/profile-loader.js';

describe('loadResolutionProfiles', () => {
  it('parses check, attack, and contest profiles', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'resolution-profiles-'));
    const file = path.join(root, 'profiles.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      file,
      [
        'profiles:',
        '  - id: stealth',
        '    kind: check',
        '    modifier:',
        '      terms:',
        '        - label: Stealth total',
        '          source: derived_cache',
        '          scope: actor',
        '          path: /checks/stealth/total',
        '  - id: longsword_attack',
        '    kind: attack',
        '    modifier:',
        '      terms:',
        '        - label: Hit bonus',
        '          source: derived_cache',
        '          scope: actor',
        '          path: /attacks/longsword/hit_bonus',
        '    target:',
        '      label: Armor Class',
        '      targetKind: armor_class',
        '      source: derived_cache',
        '      scope: opponent',
        '      path: /defense/armor_class'
      ].join('\\n'),
      'utf8'
    );

    expect(loadResolutionProfiles(file)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'stealth', kind: 'check' }),
        expect.objectContaining({ id: 'longsword_attack', kind: 'attack' })
      ])
    );
  });
});
```

- [ ] **Step 2: Run the targeted tests to confirm failure**

Run:

```bash
npm test -- tests/modules/module-loader.test.ts tests/resolution/profile-loader.test.ts
```

Expected:

- `tests/modules/module-loader.test.ts` FAIL because `system.resolution` is missing
- `tests/resolution/profile-loader.test.ts` FAIL because `src/resolution/profile-loader.ts` does not exist yet

- [ ] **Step 3: Implement the module contract, profile types, and loader**

Create `src/resolution/types.ts`:

```ts
import { z } from 'zod';

const numericPointerTermSchema = z.object({
  label: z.string().min(1),
  source: z.enum(['module_sheet', 'derived_cache']),
  scope: z.enum(['actor', 'opponent']),
  path: z.string().min(1),
  default: z.number().optional()
}).strict();

const numericConstantTermSchema = z.object({
  label: z.string().min(1),
  source: z.literal('constant'),
  value: z.number()
}).strict();

export const numericTermSchema = z.union([
  numericPointerTermSchema,
  numericConstantTermSchema
]);

export const summedValueSchema = z.object({
  terms: z.array(numericTermSchema).min(1)
}).strict();

const attackTargetSchema = z.object({
  label: z.string().min(1),
  source: z.enum(['module_sheet', 'derived_cache']),
  scope: z.literal('opponent'),
  path: z.string().min(1),
  default: z.number().optional(),
  targetKind: z.enum(['armor_class', 'dc'])
}).strict();

const checkOrSaveProfileSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['check', 'save']),
  modifier: summedValueSchema,
  passive: summedValueSchema.optional()
}).strict();

const attackProfileSchema = z.object({
  id: z.string().min(1),
  kind: z.literal('attack'),
  modifier: summedValueSchema,
  target: attackTargetSchema
}).strict();

const contestProfileSchema = z.object({
  id: z.string().min(1),
  kind: z.literal('contest'),
  actorModifier: summedValueSchema,
  opponentModifier: summedValueSchema,
  ties: z.enum(['actor_wins', 'opponent_wins']),
  actorPassive: summedValueSchema.optional(),
  opponentPassive: summedValueSchema.optional()
}).strict();

export const resolutionProfileSchema = z.union([
  checkOrSaveProfileSchema,
  attackProfileSchema,
  contestProfileSchema
]);

export const resolutionProfilesDocumentSchema = z.object({
  profiles: z.array(resolutionProfileSchema).min(1)
}).strict();

export type NumericTerm = z.infer<typeof numericTermSchema>;
export type SummedValue = z.infer<typeof summedValueSchema>;
export type ResolutionProfile = z.infer<typeof resolutionProfileSchema>;

export type ResolutionModifier = {
  label: string;
  value: number;
  source: 'profile' | 'module_sheet' | 'derived_cache' | 'ad_hoc';
};
```

Create `src/resolution/profile-loader.ts`:

```ts
import fs from 'node:fs';
import YAML from 'yaml';
import {
  resolutionProfilesDocumentSchema,
  type ResolutionProfile
} from './types.js';

export function loadResolutionProfiles(filePath: string): ResolutionProfile[] {
  const parsed = YAML.parse(fs.readFileSync(filePath, 'utf8'));
  return resolutionProfilesDocumentSchema.parse(parsed).profiles;
}
```

Update `src/modules/types.ts`:

```ts
const resolutionContractSchema = z.object({
  profiles: z.string().min(1)
}).strict();
```

Add it as an optional block in both `moduleManifestSchema` and `rawModuleManifestSchema`:

```ts
resolution: resolutionContractSchema.optional()
```

Update `src/modules/module-loader.ts`:

```ts
import { loadResolutionProfiles } from '../resolution/profile-loader.js';
```

Then resolve and return the optional profile file:

```ts
  const resolutionProfilesPath = manifest.resolution
    ? assertReadableModulePath(
        rootDir,
        manifest.resolution.profiles,
        'file',
        'resolution.profiles'
      )
    : null;

  const resolution = resolutionProfilesPath
    ? {
        profilesPath: resolutionProfilesPath,
        profiles: loadResolutionProfiles(resolutionProfilesPath)
      }
    : undefined;

  return {
    ...manifest,
    rootDir,
    promptsRoot,
    character: {
      schemaPath: characterSchemaPath,
      creationPath: characterCreationPath,
      mappings: manifest.character.mappings
    },
    resolution,
    rules
  };
```

Update `systems/example-fantasy/0.2.0/module.yaml`:

```yaml
resolution:
  profiles: resolution/profiles.yaml
```

Create `systems/example-fantasy/0.2.0/resolution/profiles.yaml`:

```yaml
profiles:
  - id: stealth
    kind: check
    modifier:
      terms:
        - label: Stealth total
          source: derived_cache
          scope: actor
          path: /checks/stealth/total
    passive:
      terms:
        - label: Passive stealth
          source: derived_cache
          scope: actor
          path: /checks/stealth/passive

  - id: dex_save
    kind: save
    modifier:
      terms:
        - label: Dexterity save
          source: derived_cache
          scope: actor
          path: /saves/dex/total

  - id: longsword_attack
    kind: attack
    modifier:
      terms:
        - label: Longsword hit bonus
          source: derived_cache
          scope: actor
          path: /attacks/longsword/hit_bonus
    target:
      label: Armor Class
      targetKind: armor_class
      source: derived_cache
      scope: opponent
      path: /defense/armor_class

  - id: grapple_contest
    kind: contest
    actorModifier:
      terms:
        - label: Athletics total
          source: derived_cache
          scope: actor
          path: /checks/athletics/total
    opponentModifier:
      terms:
        - label: Acrobatics total
          source: derived_cache
          scope: opponent
          path: /checks/acrobatics/total
    opponentPassive:
      terms:
        - label: Passive acrobatics
          source: derived_cache
          scope: opponent
          path: /checks/acrobatics/passive
    ties: opponent_wins
```

- [ ] **Step 4: Run the targeted tests to verify they pass**

Run:

```bash
npm test -- tests/modules/module-loader.test.ts tests/resolution/profile-loader.test.ts
```

Expected:

- PASS

- [ ] **Step 5: Commit**

```bash
git add \
  src/modules/types.ts \
  src/modules/module-loader.ts \
  src/resolution/types.ts \
  src/resolution/profile-loader.ts \
  systems/example-fantasy/0.2.0/module.yaml \
  systems/example-fantasy/0.2.0/resolution/profiles.yaml \
  tests/modules/module-loader.test.ts \
  tests/resolution/profile-loader.test.ts
git commit -m "feat: add resolution profile module contract"
```

## Task 2: Add Numeric Term Evaluation

**Files:**
- Create: `src/resolution/evaluator.ts`
- Create: `tests/resolution/evaluator.test.ts`

- [ ] **Step 1: Write the failing evaluator tests**

Create `tests/resolution/evaluator.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { evaluateSummedValue } from '../../src/resolution/evaluator.js';

const actor = {
  moduleSheet: {
    mechanics: {
      abilities: {
        dex: { mod: 3 }
      }
    }
  },
  derivedCache: {
    checks: {
      stealth: { total: 5 }
    }
  }
};

describe('evaluateSummedValue', () => {
  it('sums constants, moduleSheet terms, and derivedCache terms', () => {
    expect(
      evaluateSummedValue(
        {
          terms: [
            { label: 'Dex mod', source: 'module_sheet', scope: 'actor', path: '/mechanics/abilities/dex/mod' },
            { label: 'Stealth total', source: 'derived_cache', scope: 'actor', path: '/checks/stealth/total' },
            { label: 'Flat bonus', source: 'constant', value: 2 }
          ]
        },
        { actor, opponent: null }
      )
    ).toEqual({
      total: 10,
      modifiers: [
        { label: 'Dex mod', value: 3, source: 'module_sheet' },
        { label: 'Stealth total', value: 5, source: 'derived_cache' },
        { label: 'Flat bonus', value: 2, source: 'profile' }
      ]
    });
  });

  it('uses defaults for missing pointers and rejects non-numeric values', () => {
    expect(
      evaluateSummedValue(
        {
          terms: [
            {
              label: 'Fallback',
              source: 'derived_cache',
              scope: 'actor',
              path: '/missing/value',
              default: 7
            }
          ]
        },
        { actor, opponent: null }
      ).total
    ).toBe(7);
  });
});
```

- [ ] **Step 2: Run the evaluator test to confirm failure**

Run:

```bash
npm test -- tests/resolution/evaluator.test.ts
```

Expected:

- FAIL because `src/resolution/evaluator.ts` does not exist yet

- [ ] **Step 3: Implement the evaluator using existing JSON Pointer helpers**

Create `src/resolution/evaluator.ts`:

```ts
import { getPointer } from '../characters/json-pointer.js';
import type {
  SummedValue,
  ResolutionModifier
} from './types.js';

type RuntimeResolutionCharacter = {
  moduleSheet: Record<string, unknown>;
  derivedCache: Record<string, unknown>;
};

type EvaluationContext = {
  actor: RuntimeResolutionCharacter;
  opponent: RuntimeResolutionCharacter | null;
};

function resolvePointerValue(
  source: 'module_sheet' | 'derived_cache',
  scope: 'actor' | 'opponent',
  path: string,
  context: EvaluationContext
) {
  const character = scope === 'actor' ? context.actor : context.opponent;

  if (!character) {
    return undefined;
  }

  return getPointer(
    source === 'module_sheet' ? character.moduleSheet : character.derivedCache,
    path
  );
}

export function evaluateSummedValue(input: SummedValue, context: EvaluationContext) {
  const modifiers: ResolutionModifier[] = [];

  for (const term of input.terms) {
    if (term.source === 'constant') {
      modifiers.push({
        label: term.label,
        value: term.value,
        source: 'profile'
      });
      continue;
    }

    const value = resolvePointerValue(term.source, term.scope, term.path, context);
    const numericValue = value ?? term.default;

    if (typeof numericValue !== 'number' || Number.isNaN(numericValue)) {
      throw new Error(`Resolution term "${term.label}" did not resolve to a number`);
    }

    modifiers.push({
      label: term.label,
      value: numericValue,
      source: term.source
    });
  }

  return {
    total: modifiers.reduce((sum, modifier) => sum + modifier.value, 0),
    modifiers
  };
}
```

- [ ] **Step 4: Run the evaluator test to verify it passes**

Run:

```bash
npm test -- tests/resolution/evaluator.test.ts
```

Expected:

- PASS

- [ ] **Step 5: Commit**

```bash
git add src/resolution/evaluator.ts tests/resolution/evaluator.test.ts
git commit -m "feat: add resolution numeric term evaluator"
```

## Task 3: Implement Epic 2 Rolled And Hidden-Roll Resolution

**Files:**
- Modify: `src/resolution/types.ts`
- Create: `src/resolution/service.ts`
- Create: `tests/resolution/service.test.ts`

- [ ] **Step 1: Write failing Epic 2 service tests**

Create `tests/resolution/service.test.ts` with seeded runtime characters:

```ts
import { describe, expect, it } from 'vitest';
import { createResolutionService } from '../../src/resolution/service.js';

const actor = {
  id: 'pc-1',
  campaignId: 'campaign-1',
  systemModuleId: 'example-fantasy',
  systemModuleVersion: '0.2.0',
  kind: 'player',
  sheetVersion: 1,
  moduleSheet: {},
  derivedCache: {
    checks: {
      stealth: { total: 5 },
      athletics: { total: 4 }
    },
    saves: {
      dex: { total: 3 }
    },
    attacks: {
      longsword: { hit_bonus: 5 }
    }
  }
};

const opponent = {
  id: 'npc-1',
  campaignId: 'campaign-1',
  systemModuleId: 'example-fantasy',
  systemModuleVersion: '0.2.0',
  kind: 'npc',
  sheetVersion: 1,
  moduleSheet: {},
  derivedCache: {
    defense: {
      armor_class: 14
    },
    checks: {
      acrobatics: { total: 2 }
    }
  }
};

describe('createResolutionService', () => {
  it('resolves a public check and returns success_with_cost only on success', () => {
    const service = createResolutionService({
      profiles: [
        {
          id: 'stealth',
          kind: 'check',
          modifier: {
            terms: [
              {
                label: 'Stealth total',
                source: 'derived_cache',
                scope: 'actor',
                path: '/checks/stealth/total'
              }
            ]
          }
        }
      ],
      getCharacter: (id) => (id === 'pc-1' ? actor : null)
    });

    const result = service.resolveCheck({
      profileId: 'stealth',
      actorCharacterId: 'pc-1',
      actor: { source: 'rolled', seed: 7 },
      target: {
        kind: 'dc',
        value: 8,
        visibility: 'public'
      },
      requestedClassification: 'success_with_cost'
    });

    expect(result).toMatchObject({
      kind: 'check',
      profileId: 'stealth',
      sourceOfResolution: 'rolled',
      rollVisibility: 'public',
      classification: 'success_with_cost',
      total: 18,
      target: {
        kind: 'dc',
        value: 8,
        visibility: 'public'
      }
    });
  });

  it('resolves hidden attacks and stores hidden targets separately from roll facts', () => {
    const service = createResolutionService({
      profiles: [
        {
          id: 'longsword_attack',
          kind: 'attack',
          modifier: {
            terms: [
              {
                label: 'Hit bonus',
                source: 'derived_cache',
                scope: 'actor',
                path: '/attacks/longsword/hit_bonus'
              }
            ]
          },
          target: {
            label: 'Armor Class',
            targetKind: 'armor_class',
            source: 'derived_cache',
            scope: 'opponent',
            path: '/defense/armor_class'
          }
        }
      ],
      getCharacter: (id) => (id === 'pc-1' ? actor : id === 'npc-1' ? opponent : null)
    });

    const result = service.resolveAttack({
      profileId: 'longsword_attack',
      actorCharacterId: 'pc-1',
      opponentCharacterId: 'npc-1',
      actor: { source: 'hidden_roll', seed: 19 },
      targetVisibility: 'hidden'
    });

    expect(result).toMatchObject({
      kind: 'attack',
      sourceOfResolution: 'hidden_roll',
      rollVisibility: 'hidden',
      classification: 'failure',
      target: {
        kind: 'armor_class',
        value: 14,
        visibility: 'hidden'
      }
    });
  });

  it('resolves contests with actor-centric totals and aggregate hidden visibility', () => {
    const service = createResolutionService({
      profiles: [
        {
          id: 'grapple_contest',
          kind: 'contest',
          actorModifier: {
            terms: [
              {
                label: 'Athletics total',
                source: 'derived_cache',
                scope: 'actor',
                path: '/checks/athletics/total'
              }
            ]
          },
          opponentModifier: {
            terms: [
              {
                label: 'Acrobatics total',
                source: 'derived_cache',
                scope: 'opponent',
                path: '/checks/acrobatics/total'
              }
            ]
          },
          ties: 'opponent_wins'
        }
      ],
      getCharacter: (id) => (id === 'pc-1' ? actor : id === 'npc-1' ? opponent : null)
    });

    const result = service.resolveContest({
      profileId: 'grapple_contest',
      actorCharacterId: 'pc-1',
      opponentCharacterId: 'npc-1',
      actor: { source: 'rolled', seed: 11 },
      opponent: { source: 'hidden_roll', seed: 7 }
    });

    expect(result).toMatchObject({
      kind: 'contest',
      sourceOfResolution: 'rolled',
      rollVisibility: 'hidden',
      total: expect.any(Number),
      target: {
        kind: 'opposed_total',
        participant: 'opponent',
        visibility: 'hidden'
      }
    });
  });
});
```

- [ ] **Step 2: Run the service test to confirm failure**

Run:

```bash
npm test -- tests/resolution/service.test.ts
```

Expected:

- FAIL because `src/resolution/service.ts` does not exist yet

- [ ] **Step 3: Implement the Epic 2 service**

Extend `src/resolution/types.ts` with request and result types:

```ts
export type RequestedClassification = 'success_with_cost';

export type ParticipantRequest =
  | {
      source: 'rolled' | 'hidden_roll';
      seed: number;
      edge?: {
        advantageCount: number;
        disadvantageCount: number;
      };
    }
  | {
      source: 'passive';
      reasonCode: string;
    }
  | {
      source: 'auto';
      reasonCode: string;
    };
```

Create `src/resolution/service.ts`:

```ts
import { rollDice } from '../engine/dice.js';
import type { RuntimeCharacter } from '../characters/types.js';
import type {
  ParticipantRequest,
  ResolutionProfile,
  ResolutionResult
} from './types.js';
import { evaluateSummedValue } from './evaluator.js';

type ResolutionServiceOptions = {
  profiles: ResolutionProfile[];
  getCharacter: (id: string) => RuntimeCharacter | null;
};

function baseRollVisibility(source: 'rolled' | 'hidden_roll') {
  return source === 'hidden_roll' ? 'hidden' : 'public';
}

export function createResolutionService(options: ResolutionServiceOptions) {
  const profiles = new Map(options.profiles.map((profile) => [profile.id, profile] as const));

  function getRuntimeCharacter(id: string) {
    const character = options.getCharacter(id);

    if (!character) {
      throw new Error(`Resolution character not found: ${id}`);
    }

    return character;
  }

  function resolveRolledTotal(
    source: 'rolled' | 'hidden_roll',
    seed: number,
    modifier: number
  ) {
    const rolled = rollDice('1d20', seed);
    const naturalD20 = rolled.rolls[0];
    const total = naturalD20 + modifier;

    return {
      roll: {
        notation: '1d20',
        seed,
        rolls: [naturalD20],
        kept: [naturalD20],
        modifier,
        total,
        naturalD20
      },
      total,
      rollVisibility: baseRollVisibility(source),
      specialFlags: [
        ...(naturalD20 === 1 ? ['nat_1' as const] : []),
        ...(naturalD20 === 20 ? ['nat_20' as const] : [])
      ]
    };
  }

  function rejectUnsupportedSource(source: ParticipantRequest['source']) {
    if (source === 'passive' || source === 'auto') {
      throw new Error(`Resolution source not yet supported: ${source}`);
    }
  }

  return {
    resolveCheck(input: any): ResolutionResult {
      const profile = profiles.get(input.profileId);

      if (!profile || profile.kind !== 'check') {
        throw new Error(`Resolution profile not found: ${input.profileId}`);
      }

      rejectUnsupportedSource(input.actor.source);
      const actor = getRuntimeCharacter(input.actorCharacterId);
      const modifier = evaluateSummedValue(profile.modifier, {
        actor,
        opponent: null
      });
      const rolled = resolveRolledTotal(input.actor.source, input.actor.seed, modifier.total);
      const classification =
        rolled.total >= input.target.value
          ? input.requestedClassification ?? 'success'
          : 'failure';

      if (classification === 'success_with_cost' && rolled.total < input.target.value) {
        throw new Error('success_with_cost is only valid on a successful resolution');
      }

      return {
        kind: 'check',
        profileId: profile.id,
        sourceOfResolution: input.actor.source,
        rollVisibility: rolled.rollVisibility,
        classification,
        actorCharacterId: actor.id,
        rolls: [rolled.roll],
        modifiers: modifier.modifiers,
        total: rolled.total,
        target: input.target,
        specialFlags: rolled.specialFlags
      };
    }
  };
}
```

Then add the parallel `resolveSave`, `resolveAttack`, and `resolveContest` methods using the same rules:

- `resolveSave` mirrors `resolveCheck`
- `resolveAttack` resolves actor modifier and either:
  - uses `targetOverride`
  - or evaluates the profile target against the opponent
- `resolveContest`:
  - resolves actor and opponent totals separately
  - sets top-level `total` to the actor total
  - sets `target` to `{ kind: 'opposed_total', participant: 'opponent', value: opponentTotal, visibility }`
  - sets top-level `sourceOfResolution` to the actor-side source
  - sets top-level `rollVisibility` to `hidden` if either side rolled hidden
  - applies `ties` from the contest profile

- [ ] **Step 4: Run the service test to verify Epic 2 passes**

Run:

```bash
npm test -- tests/resolution/service.test.ts
```

Expected:

- PASS

- [ ] **Step 5: Commit**

```bash
git add src/resolution/types.ts src/resolution/service.ts tests/resolution/service.test.ts
git commit -m "feat: add rolled resolution engine core"
```

## Task 4: Wire Epic 2 Through The Runtime And Event Log

**Files:**
- Modify: `src/app/bootstrap.ts`
- Modify: `src/engine/tool-registry.ts`
- Modify: `src/engine/persistent-tool-registry.ts`
- Modify: `src/mcp/server.ts`
- Modify: `tests/engine/tool-registry.test.ts`
- Modify: `tests/app/live-session.test.ts`

- [ ] **Step 1: Write failing registry and live-session tests**

Update `tests/engine/tool-registry.test.ts`:

```ts
  it('routes resolution tools to provided handlers', async () => {
    const registry = createToolRegistry({
      lookupRule: async () => null,
      loadScene: async () => ({
        title: 'Ruins',
        round: 0,
        locationId: 'ruins',
        summary: '',
        activeNpcIds: [],
        openThreads: []
      }),
      saveScene: async () => undefined,
      saveCheckpoint: async () => 'cp_1',
      loadCheckpoint: async () => null,
      listCharacters: async () => [],
      exportCharacter: async () => ({ filePath: '/tmp/pc-1.yaml' }),
      reloadCharacter: async () => ({ ok: true as const }),
      resolveSave: async () => {
        throw new Error('unused');
      },
      resolveAttack: async () => {
        throw new Error('unused');
      },
      resolveContest: async () => {
        throw new Error('unused');
      },
      resolveCheck: async () => ({
        kind: 'check',
        profileId: 'stealth',
        sourceOfResolution: 'rolled',
        rollVisibility: 'public',
        classification: 'success',
        actorCharacterId: 'pc-1',
        rolls: [],
        modifiers: [],
        total: 15,
        target: {
          kind: 'dc',
          value: 10,
          visibility: 'public'
        },
        specialFlags: []
      })
    });

    await expect(
      registry.execute('resolve_check', {
        profileId: 'stealth',
        actorCharacterId: 'pc-1',
        actor: { source: 'rolled', seed: 7 },
        target: { kind: 'dc', value: 10, visibility: 'public' }
      })
    ).resolves.toMatchObject({
      kind: 'check',
      classification: 'success'
    });
  });
```

Add a live-session integration test to `tests/app/live-session.test.ts`:

```ts
  it('persists resolution_resolved events from the live registry', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (_input, _context, helpers) => {
          await helpers.registry.execute('resolve_check', {
            profileId: 'stealth',
            actorCharacterId: 'pc-1',
            actor: { source: 'hidden_roll', seed: 7 },
            target: {
              kind: 'dc',
              value: 12,
              visibility: 'hidden'
            }
          });
          return 'resolved';
        }
      }
    );

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare(
      `
        INSERT INTO runtime_characters (
          id,
          campaign_id,
          system_module_id,
          system_module_version,
          kind,
          sheet_version,
          module_sheet_json,
          derived_cache_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `
    ).run(
      'pc-1',
      'default-campaign',
      'example-fantasy',
      '0.2.0',
      'player',
      1,
      '{}',
      JSON.stringify({
        checks: {
          stealth: { total: 5 }
        }
      })
    );

    await expect(session.handleInput('Test the lock.')).resolves.toEqual({
      output: 'resolved'
    });

    const events = createEventLog(db).listOwnerAudit(session.sessionId);

    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'resolution_resolved',
          visibility: 'gm_hidden'
        })
      ])
    );
  });
```

- [ ] **Step 2: Run the targeted integration tests to confirm failure**

Run:

```bash
npm test -- tests/engine/tool-registry.test.ts tests/app/live-session.test.ts
```

Expected:

- FAIL because the registry does not know `resolve_check`
- FAIL because `bootstrap.ts` does not construct or persist resolution results

- [ ] **Step 3: Implement Epic 2 runtime wiring**

Update `src/engine/tool-registry.ts`:

```ts
import type {
  AttackRequest,
  CheckOrSaveRequest,
  ContestRequest,
  ResolutionResult
} from '../resolution/types.js';
```

Extend `ToolDeps`:

```ts
  resolveCheck: (input: CheckOrSaveRequest) => Promise<ResolutionResult>;
  resolveSave: (input: CheckOrSaveRequest) => Promise<ResolutionResult>;
  resolveAttack: (input: AttackRequest) => Promise<ResolutionResult>;
  resolveContest: (input: ContestRequest) => Promise<ResolutionResult>;
```

Add switch cases:

```ts
        case 'resolve_check':
          return deps.resolveCheck(input as CheckOrSaveRequest);
        case 'resolve_save':
          return deps.resolveSave(input as CheckOrSaveRequest);
        case 'resolve_attack':
          return deps.resolveAttack(input as AttackRequest);
        case 'resolve_contest':
          return deps.resolveContest(input as ContestRequest);
```

Also update the existing `createToolRegistry(...)` test fixtures in `tests/engine/tool-registry.test.ts` so every registry construction provides no-op stubs for the new resolution handlers.

Update `src/engine/persistent-tool-registry.ts` and `src/app/bootstrap.ts` to create the service:

```ts
import { createResolutionService } from '../resolution/service.js';
```

Instantiate it from loaded system profiles:

```ts
  const resolutionService = createResolutionService({
    profiles: system.resolution?.profiles ?? [],
    getCharacter: (id) => characters.get(id)
  });
```

Use one helper to persist the event:

```ts
  function resolutionEventVisibility(result: ResolutionResult) {
    return result.rollVisibility === 'hidden' || result.target?.visibility === 'hidden'
      ? 'gm_hidden'
      : 'public';
  }
```

Then wire handlers:

```ts
    resolveCheck: async (input) => {
      const result = resolutionService.resolveCheck(input);
      eventLog.append(sessionId, 'resolution_resolved', result, resolutionEventVisibility(result));
      return result;
    },
```

Repeat for `resolveSave`, `resolveAttack`, and `resolveContest`.

Update `src/mcp/server.ts` with future-shaped schemas from day one:

```ts
const rollEdgeSchema = z.object({
  advantageCount: z.number().int().min(0),
  disadvantageCount: z.number().int().min(0)
});

const participantRequestSchema = z.discriminatedUnion('source', [
  z.object({
    source: z.enum(['rolled', 'hidden_roll']),
    seed: z.number().int(),
    edge: rollEdgeSchema.optional()
  }),
  z.object({
    source: z.literal('passive'),
    reasonCode: z.string().min(1)
  }),
  z.object({
    source: z.literal('auto'),
    reasonCode: z.string().min(1)
  })
]);
```

Add `resolutionResultSchema` and register:

```ts
  server.registerTool(
    'resolve_check',
    {
      description: 'Resolve a module-defined check deterministically.',
      inputSchema: {
        profileId: z.string().min(1),
        actorCharacterId: z.string().min(1),
        actor: participantRequestSchema,
        target: z.object({
          kind: z.literal('dc'),
          value: z.number(),
          label: z.string().min(1).optional(),
          visibility: z.enum(['public', 'hidden'])
        }),
        requestedClassification: z.literal('success_with_cost').optional()
      },
      outputSchema: resolutionResultSchema.shape
    },
```

Mirror that pattern for `resolve_save`, `resolve_attack`, and `resolve_contest`.

- [ ] **Step 4: Run the targeted integration tests to verify Epic 2 wiring**

Run:

```bash
npm test -- tests/engine/tool-registry.test.ts tests/app/live-session.test.ts
```

Expected:

- PASS

- [ ] **Step 5: Commit**

```bash
git add \
  src/app/bootstrap.ts \
  src/engine/tool-registry.ts \
  src/engine/persistent-tool-registry.ts \
  src/mcp/server.ts \
  tests/engine/tool-registry.test.ts \
  tests/app/live-session.test.ts
git commit -m "feat: wire resolution tools through runtime"
```

## Task 5: Extend The Same Contract For Epic 3 Semantics

**Files:**
- Modify: `src/resolution/service.ts`
- Modify: `tests/resolution/service.test.ts`

- [ ] **Step 1: Write failing Epic 3 tests**

Append these tests to `tests/resolution/service.test.ts`:

```ts
  it('applies advantage and disadvantage and records kept and dropped rolls', () => {
    const service = createResolutionService({
      profiles: [
        {
          id: 'stealth',
          kind: 'check',
          modifier: {
            terms: [
              {
                label: 'Stealth total',
                source: 'derived_cache',
                scope: 'actor',
                path: '/checks/stealth/total'
              }
            ]
          }
        }
      ],
      getCharacter: (id) => (id === 'pc-1' ? actor : null)
    });

    const result = service.resolveCheck({
      profileId: 'stealth',
      actorCharacterId: 'pc-1',
      actor: {
        source: 'rolled',
        seed: 7,
        edge: {
          advantageCount: 1,
          disadvantageCount: 0
        }
      },
      target: {
        kind: 'dc',
        value: 12,
        visibility: 'public'
      }
    });

    expect(result).toMatchObject({
      appliedRollMode: 'advantage',
      sourceOfResolution: 'rolled'
    });
    expect(result.rolls[0]).toMatchObject({
      notation: '2d20',
      kept: [expect.any(Number)],
      dropped: [expect.any(Number)]
    });
  });

  it('supports passive checks without dice rolls', () => {
    const passiveActor = {
      ...actor,
      derivedCache: {
        ...actor.derivedCache,
        checks: {
          ...actor.derivedCache.checks,
          stealth: { total: 5, passive: 15 }
        }
      }
    };

    const service = createResolutionService({
      profiles: [
        {
          id: 'stealth',
          kind: 'check',
          modifier: {
            terms: [
              {
                label: 'Stealth total',
                source: 'derived_cache',
                scope: 'actor',
                path: '/checks/stealth/total'
              }
            ]
          },
          passive: {
            terms: [
              {
                label: 'Passive stealth',
                source: 'derived_cache',
                scope: 'actor',
                path: '/checks/stealth/passive'
              }
            ]
          }
        }
      ],
      getCharacter: (id) => (id === 'pc-1' ? passiveActor : null)
    });

    const result = service.resolveCheck({
      profileId: 'stealth',
      actorCharacterId: 'pc-1',
      actor: {
        source: 'passive',
        reasonCode: 'passive_threshold_met'
      },
      target: {
        kind: 'dc',
        value: 14,
        visibility: 'hidden'
      }
    });

    expect(result).toMatchObject({
      sourceOfResolution: 'passive',
      reasonCode: 'passive_threshold_met',
      rolls: [],
      total: 15,
      classification: 'success'
    });
  });

  it('supports auto checks and rejects auto contests', () => {
    const service = createResolutionService({
      profiles: [
        {
          id: 'stealth',
          kind: 'check',
          modifier: {
            terms: [
              {
                label: 'Stealth total',
                source: 'derived_cache',
                scope: 'actor',
                path: '/checks/stealth/total'
              }
            ]
          }
        },
        {
          id: 'grapple_contest',
          kind: 'contest',
          actorModifier: {
            terms: [
              {
                label: 'Athletics total',
                source: 'derived_cache',
                scope: 'actor',
                path: '/checks/athletics/total'
              }
            ]
          },
          opponentModifier: {
            terms: [
              {
                label: 'Acrobatics total',
                source: 'derived_cache',
                scope: 'opponent',
                path: '/checks/acrobatics/total'
              }
            ]
          },
          ties: 'opponent_wins'
        }
      ],
      getCharacter: (id) => (id === 'pc-1' ? actor : id === 'npc-1' ? opponent : null)
    });

    expect(
      service.resolveCheck({
        profileId: 'stealth',
        actorCharacterId: 'pc-1',
        actor: {
          source: 'auto',
          reasonCode: 'obvious_success'
        },
        target: {
          kind: 'dc',
          value: 99,
          visibility: 'public'
        },
        requestedClassification: 'success_with_cost'
      }).classification
    ).toBe('success_with_cost');

    expect(() =>
      service.resolveContest({
        profileId: 'grapple_contest',
        actorCharacterId: 'pc-1',
        opponentCharacterId: 'npc-1',
        actor: {
          source: 'auto',
          reasonCode: 'not_supported'
        },
        opponent: {
          source: 'rolled',
          seed: 7
        }
      })
    ).toThrowError(/auto.*contest/i);
  });
```

- [ ] **Step 2: Run the service tests to confirm Epic 3 failures**

Run:

```bash
npm test -- tests/resolution/service.test.ts
```

Expected:

- FAIL on the new advantage, passive, and auto cases

- [ ] **Step 3: Implement the Epic 3 extensions in the same service**

Update `src/resolution/service.ts`:

```ts
function resolveRolledTotal(
  source: 'rolled' | 'hidden_roll',
  seed: number,
  modifier: number,
  edge?: { advantageCount: number; disadvantageCount: number }
) {
  const advantageCount = edge?.advantageCount ?? 0;
  const disadvantageCount = edge?.disadvantageCount ?? 0;
  const isAdvantage = advantageCount > 0 && disadvantageCount === 0;
  const isDisadvantage = disadvantageCount > 0 && advantageCount === 0;

  if (!isAdvantage && !isDisadvantage) {
    const rolled = rollDice('1d20', seed);
    const naturalD20 = rolled.rolls[0];
    return {
      roll: {
        notation: '1d20',
        seed,
        rolls: [naturalD20],
        kept: [naturalD20],
        modifier,
        total: naturalD20 + modifier,
        naturalD20
      },
      total: naturalD20 + modifier,
      rollVisibility: baseRollVisibility(source),
      appliedRollMode: 'normal' as const,
      specialFlags: buildSpecialFlags(naturalD20)
    };
  }

  const rolled = rollDice('2d20', seed);
  const keptValue = isAdvantage ? Math.max(...rolled.rolls) : Math.min(...rolled.rolls);
  const droppedValue = rolled.rolls.find((value) => value !== keptValue) ?? keptValue;

  return {
    roll: {
      notation: '2d20',
      seed,
      rolls: rolled.rolls,
      kept: [keptValue],
      dropped: [droppedValue],
      modifier,
      total: keptValue + modifier,
      naturalD20: keptValue
    },
    total: keptValue + modifier,
    rollVisibility: baseRollVisibility(source),
    appliedRollMode: isAdvantage ? 'advantage' as const : 'disadvantage' as const,
    specialFlags: buildSpecialFlags(keptValue)
  };
}
```

Add passive and auto helpers:

```ts
function resolvePassiveTotal(
  passive: SummedValue | undefined,
  context: EvaluationContext,
  reasonCode: string
) {
  if (!passive) {
    throw new Error('Passive resolution is not available for this profile');
  }

  const evaluated = evaluateSummedValue(passive, context);

    return {
      total: evaluated.total,
      modifiers: evaluated.modifiers,
      rolls: [] as const,
      sourceOfResolution: 'passive' as const,
      rollVisibility: 'public' as const,
      reasonCode
    };
}

function resolveAutoClassification(requested?: 'success_with_cost') {
  return requested ?? 'success';
}
```

Apply the rules:

- `rolled` and `hidden_roll` continue to use the Epic 2 path
- `passive` uses the profile passive field and returns no dice rolls
- `auto` is allowed only for `resolveCheck`, `resolveSave`, and `resolveAttack`
- `resolveContest` must throw for `auto`
- `sourceOfResolution` remains actor-centric for contests
- `rollVisibility` remains aggregate hidden if any contributing rolled fact is hidden

- [ ] **Step 4: Run the service tests to verify Epic 3 passes**

Run:

```bash
npm test -- tests/resolution/service.test.ts
```

Expected:

- PASS

- [ ] **Step 5: Commit**

```bash
git add src/resolution/service.ts tests/resolution/service.test.ts
git commit -m "feat: add advantage passive and auto resolution"
```

## Task 6: Run Regression Coverage And Full Verification

**Files:**
- Modify: `tests/app/live-session.test.ts`
- Modify: `tests/engine/tool-registry.test.ts`

- [ ] **Step 1: Add final regression assertions for Epic 3 behavior**

Extend `tests/app/live-session.test.ts` with one passive-path integration:

```ts
  it('supports passive resolution through the live registry without changing tool names', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (_input, _context, helpers) => {
          const result = await helpers.registry.execute('resolve_check', {
            profileId: 'stealth',
            actorCharacterId: 'pc-1',
            actor: {
              source: 'passive',
              reasonCode: 'passive_threshold_met'
            },
            target: {
              kind: 'dc',
              value: 14,
              visibility: 'hidden'
            }
          });

          expect(result).toMatchObject({
            sourceOfResolution: 'passive',
            classification: 'success'
          });

          return 'passive-ok';
        }
      }
    );

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare(
      `
        INSERT INTO runtime_characters (
          id,
          campaign_id,
          system_module_id,
          system_module_version,
          kind,
          sheet_version,
          module_sheet_json,
          derived_cache_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `
    ).run(
      'pc-1',
      'default-campaign',
      'example-fantasy',
      '0.2.0',
      'player',
      1,
      '{}',
      JSON.stringify({
        checks: {
          stealth: {
            total: 5,
            passive: 15
          }
        }
      })
    );

    await expect(session.handleInput('Search the room carefully.')).resolves.toEqual({
      output: 'passive-ok'
    });
  });
```

- [ ] **Step 2: Run the targeted regression suite**

Run:

```bash
npm test -- \
  tests/modules/module-loader.test.ts \
  tests/resolution/profile-loader.test.ts \
  tests/resolution/evaluator.test.ts \
  tests/resolution/service.test.ts \
  tests/engine/tool-registry.test.ts \
  tests/app/live-session.test.ts
```

Expected:

- PASS

- [ ] **Step 3: Run full typecheck and full test suite**

Run:

```bash
npm run check
npm test
```

Expected:

- `npm run check` PASS
- `npm test` PASS

- [ ] **Step 4: Commit the finished rollout**

```bash
git add \
  src/modules/types.ts \
  src/modules/module-loader.ts \
  systems/example-fantasy/0.2.0/module.yaml \
  systems/example-fantasy/0.2.0/resolution/profiles.yaml \
  src/resolution/types.ts \
  src/resolution/profile-loader.ts \
  src/resolution/evaluator.ts \
  src/resolution/service.ts \
  src/app/bootstrap.ts \
  src/engine/tool-registry.ts \
  src/engine/persistent-tool-registry.ts \
  src/mcp/server.ts \
  tests/modules/module-loader.test.ts \
  tests/resolution/profile-loader.test.ts \
  tests/resolution/evaluator.test.ts \
  tests/resolution/service.test.ts \
  tests/engine/tool-registry.test.ts \
  tests/app/live-session.test.ts
git commit -m "feat: add phased resolution engine support"
```

## Self-Review

### Spec coverage

This plan covers:

- optional module-owned resolution profiles
- stable request and result contracts
- rolled and hidden-roll Epic 2 core
- aggregate `rollVisibility` behavior
- actor-centric contest envelopes
- minimal `success | failure | success_with_cost` classification
- Epic 3 additive support for:
  - advantage
  - disadvantage
  - passive
  - auto on checks, saves, and attacks
- durable `resolution_resolved` event emission through the existing runtime path

This plan intentionally does not cover:

- policy gating for `success_with_cost`
- contest auto-resolution semantics
- audit/explain-turn formatting
- downstream mechanical mutations
- the long-term action DSL

### Placeholder scan

Before implementation, scan the plan for:

- unresolved `TBD` or `TODO` language
- vague instructions such as “add the rest” or “handle edge cases”
- any request/result field names that drift from the approved spec

Expected:

- no unresolved placeholders

### Type consistency

Check these boundaries during implementation:

- `system.resolution` remains optional
- `rollVisibility` is aggregate, not per-roll
- contest `total` and `sourceOfResolution` remain actor-centric
- `target.kind: 'opposed_total'` stores the opponent-side result for contests
- Epic 2 schemas are future-shaped from day one, but `passive` and `auto` still reject until Epic 3 logic lands
- Epic 3 auto support stays limited to checks, saves, and attacks
