# Combat, Initiative, And Time Model Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Epic 5 by adding a dedicated progression ledger, projected cadence read models, deterministic cadence tools, and Epic 4 progression integration without leaking D&D assumptions into core runtime contracts.

**Architecture:** Add a focused `src/cadence/` subsystem for module cadence definitions, progression command types, read-model projection, and progression orchestration. Persist authoritative cadence changes in new SQLite tables, project compact current-state views for runtime reads, mirror committed batches to `event_log`, and have cadence commits derive Epic 4 expiry and recovery contexts atomically.

**Tech Stack:** TypeScript, Node.js 22, SQLite via `better-sqlite3`, `yaml`, `zod`, `vitest`, existing event-log/audit plumbing, existing bootstrap and MCP registry flow

---

## Scope Check

This plan implements the approved Epic 5 platform slice:

- dedicated progression ledger
- materialized cadence read models
- combatant roster and initiative ordering
- combat turn and action-slot lifecycle
- event-driven elapsed time, travel pace, and rest lifecycle
- cadence packet delivery to the GM runtime
- Epic 4 integration through derived progression contexts

It intentionally stops before:

- D&D module authoring
- Epic 7 narrative consequence state
- Epic 9 authoring helpers beyond the cadence contract seam
- richer explainability beyond mirrored progression audit events

These slices are tightly sequential and share the same persistence, projection, and tool boundaries, so they should remain one implementation plan rather than being split into separate plans.

## File Map

### Module cadence contract and example data

- Create: `src/cadence/types.ts`
- Create: `src/cadence/definition-loader.ts`
- Modify: `src/modules/types.ts`
- Modify: `src/modules/module-loader.ts`
- Modify: `systems/example-fantasy/0.2.0/module.yaml`
- Create: `systems/example-fantasy/0.2.0/cadence/definitions.yaml`

### Persistence

- Create: `src/db/migrations/0009_progression_and_cadence.sql`
- Create: `src/db/repositories/progression-repository.ts`
- Create: `src/db/repositories/cadence-state-repository.ts`

### Cadence runtime

- Create: `src/cadence/projector.ts`
- Create: `src/cadence/service.ts`

### Runtime and MCP integration

- Modify: `src/engine/tool-registry.ts`
- Modify: `src/engine/persistent-tool-registry.ts`
- Modify: `src/app/bootstrap.ts`
- Modify: `src/mcp/server.ts`
- Modify: `src/memory/context-packet.ts`
- Modify: `src/gm/types.ts`

### Tests

- Create: `tests/cadence/definition-loader.test.ts`
- Create: `tests/db/progression-repositories.test.ts`
- Create: `tests/cadence/projector.test.ts`
- Create: `tests/cadence/service.test.ts`
- Modify: `tests/modules/module-loader.test.ts`
- Modify: `tests/db/game-db.test.ts`
- Modify: `tests/engine/tool-registry.test.ts`
- Modify: `tests/mcp/server.test.ts`
- Modify: `tests/memory/context-packet.test.ts`
- Modify: `tests/gm/codex-gm.test.ts`
- Modify: `tests/app/live-session.test.ts`

### Docs

- Modify: `README.md`
- Modify: `docs/current-state.md`
- Modify: `docs/platform-readiness-epics.md`

## Task 1: Add The Optional Module Cadence Contract

**Files:**
- Create: `src/cadence/types.ts`
- Create: `src/cadence/definition-loader.ts`
- Modify: `src/modules/types.ts`
- Modify: `src/modules/module-loader.ts`
- Modify: `systems/example-fantasy/0.2.0/module.yaml`
- Create: `systems/example-fantasy/0.2.0/cadence/definitions.yaml`
- Modify: `tests/modules/module-loader.test.ts`
- Create: `tests/cadence/definition-loader.test.ts`

- [ ] **Step 1: Write the failing cadence loader tests**

Create `tests/cadence/definition-loader.test.ts`:

```ts
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadCadenceDefinitions } from '../../src/cadence/definition-loader.js';

describe('loadCadenceDefinitions', () => {
  it('parses initiative, counters, slots, travel paces, and rest kinds', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'cadence-defs-'));
    const file = path.join(root, 'definitions.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      file,
      [
        'initiative:',
        '  mode: manual',
        '  ties: stable',
        'counters:',
        '  - id: round',
        'actionSlots:',
        '  - id: main',
        '    refreshOn:',
        '      - turn_started',
        '  - id: response',
        '    refreshOn:',
        '      - round_advanced',
        'travelPaces:',
        '  - id: steady',
        '  - id: cautious',
        'restKinds:',
        '  - id: breather',
        '    completionRecoveries:',
        '      - breather'
      ].join('\\n'),
      'utf8'
    );

    expect(loadCadenceDefinitions(file)).toEqual({
      initiative: {
        mode: 'manual',
        ties: 'stable'
      },
      counters: [{ id: 'round' }],
      actionSlots: [
        { id: 'main', refreshOn: ['turn_started'] },
        { id: 'response', refreshOn: ['round_advanced'] }
      ],
      travelPaces: [{ id: 'steady' }, { id: 'cautious' }],
      restKinds: [
        {
          id: 'breather',
          completionRecoveries: ['breather']
        }
      ]
    });
  });

  it('preserves counter order so the first declared counter remains primary', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'cadence-defs-'));
    const file = path.join(root, 'definitions.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      file,
      [
        'counters:',
        '  - id: exchange',
        '  - id: round'
      ].join('\n'),
      'utf8'
    );

    expect(loadCadenceDefinitions(file).counters.map((counter) => counter.id)).toEqual([
      'exchange',
      'round'
    ]);
  });
});
```

Append this test to `tests/modules/module-loader.test.ts`:

```ts
  it('loads optional cadence definitions from the system module', () => {
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );

    expect(system.cadence).toEqual({
      definitionsPath: expect.stringContaining('cadence/definitions.yaml'),
      definitions: {
        initiative: {
          mode: 'manual',
          ties: 'stable'
        },
        counters: [{ id: 'round' }],
        actionSlots: [
          { id: 'main', refreshOn: ['turn_started'] },
          { id: 'response', refreshOn: ['round_advanced'] }
        ],
        travelPaces: [{ id: 'steady' }, { id: 'cautious' }],
        restKinds: [
          {
            id: 'breather',
            completionRecoveries: ['breather']
          }
        ]
      }
    });
  });
```

- [ ] **Step 2: Run the targeted tests to verify they fail**

Run:

```bash
npm test -- tests/cadence/definition-loader.test.ts tests/modules/module-loader.test.ts
```

Expected:

- `tests/cadence/definition-loader.test.ts` FAIL because `src/cadence/definition-loader.ts` does not exist
- `tests/modules/module-loader.test.ts` FAIL because `system.cadence` is missing

- [ ] **Step 3: Implement cadence schemas, command types, and the YAML loader**

Create `src/cadence/types.ts`:

```ts
import { z } from 'zod';
import type { EffectExpiryContext } from '../character-state/effect-state-service.js';

const definitionIdSchema = z.string().trim().min(1);

const initiativeDefinitionSchema = z
  .object({
    mode: z.enum(['manual', 'profile']),
    profileId: definitionIdSchema.optional(),
    ties: z.enum(['stable', 'manual']).default('stable')
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.mode === 'profile' && !input.profileId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['profileId'],
        message: 'profileId is required when initiative.mode=profile'
      });
    }

    if (input.mode === 'manual' && input.profileId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['profileId'],
        message: 'profileId is only valid when initiative.mode=profile'
      });
    }
  });

const cadenceCounterDefinitionSchema = z
  .object({
    id: definitionIdSchema
  })
  .strict();

const actionSlotDefinitionSchema = z
  .object({
    id: definitionIdSchema,
    refreshOn: z.array(z.enum(['combat_started', 'turn_started', 'round_advanced'])).min(1)
  })
  .strict();

const travelPaceDefinitionSchema = z
  .object({
    id: definitionIdSchema
  })
  .strict();

const restKindDefinitionSchema = z
  .object({
    id: definitionIdSchema,
    completionRecoveries: z.array(definitionIdSchema).default([])
  })
  .strict();

export const cadenceDefinitionsDocumentSchema = z
  .object({
    initiative: initiativeDefinitionSchema.optional(),
    counters: z.array(cadenceCounterDefinitionSchema).default([]),
    actionSlots: z.array(actionSlotDefinitionSchema).default([]),
    travelPaces: z.array(travelPaceDefinitionSchema).default([]),
    restKinds: z.array(restKindDefinitionSchema).default([])
  })
  .strict();

export type CadenceDefinitionsDocument = z.infer<typeof cadenceDefinitionsDocumentSchema>;
export type ProgressionScopeType = 'session' | 'encounter' | 'combatant' | 'character';
export type ProgressionRecordKind =
  | 'combat_started'
  | 'combat_ended'
  | 'combatant_added'
  | 'combatant_removed'
  | 'initiative_order_set'
  | 'round_advanced'
  | 'turn_started'
  | 'turn_ended'
  | 'action_slot_opened'
  | 'action_slot_consumed'
  | 'time_advanced'
  | 'travel_pace_set'
  | 'rest_started'
  | 'rest_completed'
  | 'rest_interrupted';

export type ProgressionRecord = {
  id: string;
  sessionId: string;
  sequence: number;
  scopeType: ProgressionScopeType;
  scopeId: string;
  kind: ProgressionRecordKind;
  payload: Record<string, unknown>;
  originTurnId: string;
  originPolicyVersionId: number;
  createdAt: string;
};

export type CadenceSnapshot = {
  activeEncounter: null | {
    encounterId: string;
    activeCombatantId: string | null;
    activeTurnNumber: number;
    // The first declared cadence counter is the primary encounter counter.
    primaryCounter:
      | {
          counterKey: string;
          value: number | null;
        }
      | null;
    combatants: Array<{
      combatantId: string;
      displayName: string;
      sideKey?: string;
      initiativeRank?: number;
      initiativeScore?: number;
      participationStatus: string;
    }>;
    activeCombatantSlots: Array<{
      slotKey: string;
      state: 'open' | 'consumed' | 'unavailable';
    }>;
  };
  activeTravel: null | {
    paceId: string;
  };
  activeRest: null | {
    restKindId: string;
    status: 'in_progress' | 'completed' | 'interrupted';
  };
  elapsed: Array<{
    scopeType: ProgressionScopeType;
    scopeId: string;
    unit: string;
    totalAmount: number;
  }>;
  counters: Array<{
    scopeType: ProgressionScopeType;
    scopeId: string;
    counterKey: string;
    value: number;
  }>;
};

export type CadenceDerivedContext =
  | EffectExpiryContext
  | {
      kind: 'recovery_completed';
      recoveryId: string;
    };

export type CadenceMutationResult = {
  ok: true;
  cadence: CadenceSnapshot;
  committedRecords: Array<{
    id: string;
    kind: ProgressionRecordKind;
    scopeType: ProgressionScopeType;
    scopeId: string;
  }>;
  derivedContexts: CadenceDerivedContext[];
};

export type CadenceCommand =
  | {
      kind: 'start_combat';
      encounterId?: string;
      counterKey: string;
      combatants: Array<{
        combatantId: string;
        displayName: string;
        characterId?: string;
        sideKey?: string;
      }>;
      initiativeOrder: Array<{
        combatantId: string;
        rank: number;
        score?: number;
        tieBreaker?: number;
      }>;
      activeCombatantId: string;
    }
  | {
      kind: 'end_combat';
      encounterId: string;
    }
  | {
      kind: 'add_combatant';
      encounterId: string;
      combatantId: string;
      displayName: string;
      characterId?: string;
      sideKey?: string;
    }
  | {
      kind: 'remove_combatant';
      encounterId: string;
      combatantId: string;
    }
  | {
      kind: 'set_initiative_order';
      encounterId: string;
      order: Array<{
        combatantId: string;
        rank: number;
        score?: number;
        tieBreaker?: number;
      }>;
    }
  | {
      kind: 'advance_round';
      encounterId: string;
      counterKey: string;
      amount: number;
    }
  | {
      kind: 'start_combat_turn';
      encounterId: string;
      combatantId: string;
      turnNumber: number;
    }
  | {
      kind: 'end_combat_turn';
      encounterId: string;
      combatantId: string;
      turnNumber: number;
    }
  | {
      kind: 'consume_action_slot';
      encounterId: string;
      combatantId: string;
      slotKey: string;
    }
  | {
      kind: 'advance_time';
      unit: string;
      amount: number;
    }
  | {
      kind: 'set_travel_pace';
      travelStateId?: string;
      paceId: string;
    }
  | {
      kind: 'start_rest';
      restStateId?: string;
      restKindId: string;
      characterIds: string[];
    }
  | {
      kind: 'complete_rest';
      restStateId: string;
      elapsed: {
        unit: string;
        amount: number;
      };
      interrupted: boolean;
    }
  | {
      kind: 'interrupt_rest';
      restStateId: string;
    };
```

Create `src/cadence/definition-loader.ts`:

```ts
import fs from 'node:fs';
import YAML from 'yaml';
import {
  cadenceDefinitionsDocumentSchema,
  type CadenceDefinitionsDocument
} from './types.js';

export function loadCadenceDefinitions(filePath: string): CadenceDefinitionsDocument {
  const parsed = YAML.parse(fs.readFileSync(filePath, 'utf8'));
  return cadenceDefinitionsDocumentSchema.parse(parsed);
}
```

- [ ] **Step 4: Extend the module contract and add the example cadence fixture**

Modify `src/modules/types.ts`:

```ts
import type { CadenceDefinitionsDocument } from '../cadence/types.js';

const cadenceContractSchema = z
  .object({
    definitions: z.string().min(1)
  })
  .strict();

export const moduleManifestSchema = z
  .object({
    // existing fields...
    resolution: resolutionContractSchema.optional(),
    cadence: cadenceContractSchema.optional(),
    rules: z.array(z.string().min(1)).default([]),
    prompts: z.object({
      root: z.string().min(1)
    }).strict(),
    extensions: z.object({
      mode: z.enum(['declarative'])
    }).strict()
  })
  .strict();

export type LoadedSystemModule = Omit<
  ModuleManifest,
  'character' | 'resolution' | 'rules' | 'cadence'
> & {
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
  cadence?: {
    definitionsPath: string;
    definitions: CadenceDefinitionsDocument;
  };
  rules: ModuleRule[];
};
```

Modify `src/modules/module-loader.ts`:

```ts
import { loadCadenceDefinitions } from '../cadence/definition-loader.js';

  const cadenceDefinitionsPath = manifest.cadence
    ? assertReadableModulePath(
        rootDir,
        manifest.cadence.definitions,
        'file',
        'cadence.definitions'
      )
    : null;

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
    cadence: cadenceDefinitionsPath
      ? {
          definitionsPath: cadenceDefinitionsPath,
          definitions: loadCadenceDefinitions(cadenceDefinitionsPath)
        }
      : undefined,
    rules
  };
```

Modify `systems/example-fantasy/0.2.0/module.yaml`:

```yaml
resolution:
  profiles: resolution/profiles.yaml
cadence:
  definitions: cadence/definitions.yaml
rules:
  - rules/ability_checks.yaml
  - rules/initiative.yaml
```

Create `systems/example-fantasy/0.2.0/cadence/definitions.yaml`:

```yaml
initiative:
  mode: manual
  ties: stable
counters:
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

- [ ] **Step 5: Run the targeted tests and make sure they pass**

Run:

```bash
npm test -- tests/cadence/definition-loader.test.ts tests/modules/module-loader.test.ts
```

Expected: PASS for the new cadence definition loader and the module loader coverage.

- [ ] **Step 6: Commit**

```bash
git add src/cadence/types.ts src/cadence/definition-loader.ts src/modules/types.ts src/modules/module-loader.ts systems/example-fantasy/0.2.0/module.yaml systems/example-fantasy/0.2.0/cadence/definitions.yaml tests/cadence/definition-loader.test.ts tests/modules/module-loader.test.ts
git commit -m "feat: add cadence module contract"
```

## Task 2: Add Progression And Cadence Persistence

**Files:**
- Create: `src/db/migrations/0009_progression_and_cadence.sql`
- Create: `src/db/repositories/progression-repository.ts`
- Create: `src/db/repositories/cadence-state-repository.ts`
- Create: `tests/db/progression-repositories.test.ts`
- Modify: `tests/db/game-db.test.ts`

- [ ] **Step 1: Write the failing repository tests**

Create `tests/db/progression-repositories.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';
import { createTurnRepository } from '../../src/db/repositories/turn-repository.js';
import { createProgressionRepository } from '../../src/db/repositories/progression-repository.js';
import { createCadenceStateRepository } from '../../src/db/repositories/cadence-state-repository.js';

describe('progression and cadence repositories', () => {
  it('stores session-local progression sequences and cadence read models', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const turns = createTurnRepository(db);
    const progression = createProgressionRepository(db);
    const cadenceState = createCadenceStateRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      activePolicyVersion: 1
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });
    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    const records = progression.appendBatch({
      sessionId,
      originTurnId: turn.id,
      originPolicyVersionId: 1,
      records: [
        {
          scopeType: 'encounter',
          scopeId: 'enc_1',
          kind: 'combat_started',
          payload: { encounterId: 'enc_1' }
        },
        {
          scopeType: 'encounter',
          scopeId: 'enc_1',
          kind: 'round_advanced',
          payload: {
            counterKey: 'round',
            amount: 1
          }
        }
      ]
    });

    cadenceState.upsertSession({
      sessionId,
      activeEncounterId: 'enc_1',
      activeTravelStateId: null,
      activeRestStateId: null,
      lastProgressionSequence: records.at(-1)?.sequence ?? 0
    });
    cadenceState.addElapsed({
      scopeType: 'session',
      scopeId: sessionId,
      unit: 'minute',
      amount: 10
    });
    cadenceState.setCounter({
      scopeType: 'encounter',
      scopeId: 'enc_1',
      counterKey: 'round',
      value: 1
    });

    expect(records.map((record) => record.sequence)).toEqual([1, 2]);
    expect(progression.listBySession(sessionId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'combat_started',
          originTurnId: turn.id
        }),
        expect.objectContaining({
          kind: 'round_advanced',
          originPolicyVersionId: 1
        })
      ])
    );
    expect(cadenceState.getSession(sessionId)).toEqual({
      sessionId,
      activeEncounterId: 'enc_1',
      activeTravelStateId: null,
      activeRestStateId: null,
      lastProgressionSequence: 2
    });
    expect(
      cadenceState.getElapsed({
        scopeType: 'session',
        scopeId: sessionId,
        unit: 'minute'
      })
    ).toEqual({
      scopeType: 'session',
      scopeId: sessionId,
      unit: 'minute',
      totalAmount: 10
    });
    expect(
      cadenceState.getCounter({
        scopeType: 'encounter',
        scopeId: 'enc_1',
        counterKey: 'round'
      })
    ).toEqual({
      scopeType: 'encounter',
      scopeId: 'enc_1',
      counterKey: 'round',
      value: 1
    });
  });
});
```

Modify `tests/db/game-db.test.ts` migration assertion:

```ts
    expect(appliedMigrations.map((row) => row.name)).toEqual([
      '0001_init.sql',
      '0002_session_scene_state.sql',
      '0003_campaign_modules_and_policy.sql',
      '0004_event_log_visibility.sql',
      '0005_character_runtime.sql',
      '0006_policy_lifecycle_and_turns.sql',
      '0007_turn_explanations.sql',
      '0008_resource_effect_runtime.sql',
      '0009_progression_and_cadence.sql'
    ]);
```

- [ ] **Step 2: Run the targeted tests to verify they fail**

Run:

```bash
npm test -- tests/db/progression-repositories.test.ts tests/db/game-db.test.ts
```

Expected:

- FAIL because the new repositories do not exist
- FAIL because migration `0009_progression_and_cadence.sql` does not exist

- [ ] **Step 3: Add the migration and repository implementations**

Create `src/db/migrations/0009_progression_and_cadence.sql`:

```sql
CREATE TABLE IF NOT EXISTS progression_records (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('session', 'encounter', 'combatant', 'character')),
  scope_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  origin_turn_id TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
  origin_policy_version_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (session_id, sequence)
);

CREATE INDEX IF NOT EXISTS idx_progression_records_session_sequence
ON progression_records (session_id, sequence ASC);

CREATE TABLE IF NOT EXISTS session_cadence_state (
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  active_encounter_id TEXT,
  active_travel_state_id TEXT,
  active_rest_state_id TEXT,
  last_progression_sequence INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS progression_elapsed_state (
  scope_type TEXT NOT NULL CHECK (scope_type IN ('session', 'encounter', 'combatant', 'character')),
  scope_id TEXT NOT NULL,
  unit TEXT NOT NULL,
  total_amount INTEGER NOT NULL CHECK (typeof(total_amount) = 'integer' AND total_amount >= 0),
  PRIMARY KEY (scope_type, scope_id, unit)
);

CREATE TABLE IF NOT EXISTS progression_counter_state (
  scope_type TEXT NOT NULL CHECK (scope_type IN ('session', 'encounter', 'combatant', 'character')),
  scope_id TEXT NOT NULL,
  counter_key TEXT NOT NULL,
  value INTEGER NOT NULL CHECK (typeof(value) = 'integer' AND value >= 0),
  PRIMARY KEY (scope_type, scope_id, counter_key)
);

CREATE TABLE IF NOT EXISTS encounter_states (
  encounter_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('active', 'ended')),
  active_combatant_id TEXT,
  active_turn_number INTEGER NOT NULL DEFAULT 0,
  initiative_order_version INTEGER
);

CREATE TABLE IF NOT EXISTS encounter_combatant_states (
  combatant_id TEXT PRIMARY KEY,
  encounter_id TEXT NOT NULL REFERENCES encounter_states(encounter_id) ON DELETE CASCADE,
  character_id TEXT REFERENCES runtime_characters(id) ON DELETE SET NULL,
  display_name TEXT NOT NULL,
  side_key TEXT,
  participation_status TEXT NOT NULL CHECK (participation_status IN ('active', 'removed', 'defeated')),
  initiative_rank INTEGER,
  initiative_score INTEGER,
  tie_breaker INTEGER
);

CREATE TABLE IF NOT EXISTS combatant_slot_states (
  encounter_id TEXT NOT NULL REFERENCES encounter_states(encounter_id) ON DELETE CASCADE,
  combatant_id TEXT NOT NULL REFERENCES encounter_combatant_states(combatant_id) ON DELETE CASCADE,
  slot_key TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open', 'consumed', 'unavailable')),
  PRIMARY KEY (encounter_id, combatant_id, slot_key)
);

CREATE TABLE IF NOT EXISTS travel_states (
  travel_state_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  pace_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'ended')),
  metadata_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS rest_states (
  rest_state_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  rest_kind_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'interrupted')),
  metadata_json TEXT NOT NULL DEFAULT '{}'
);
```

Create `src/db/repositories/progression-repository.ts`:

```ts
import { randomUUID } from 'node:crypto';
import type { GameDb } from '../database.js';
import type { ProgressionRecord, ProgressionRecordKind, ProgressionScopeType } from '../../cadence/types.js';

export function createProgressionRepository(db: GameDb) {
  const appendBatchTx = db.transaction((input: {
    sessionId: string;
    originTurnId: string;
    originPolicyVersionId: number;
    records: Array<{
      scopeType: ProgressionScopeType;
      scopeId: string;
      kind: ProgressionRecordKind;
      payload: Record<string, unknown>;
    }>;
  }) => {
    const next = db
      .prepare(
        `SELECT COALESCE(MAX(sequence), 0) AS currentSequence
         FROM progression_records
         WHERE session_id = ?`
      )
      .get(input.sessionId) as { currentSequence: number };

    return input.records.map((record, index) => {
      const id = randomUUID();
      const sequence = next.currentSequence + index + 1;

      db.prepare(
        `INSERT INTO progression_records (
           id,
           session_id,
           sequence,
           scope_type,
           scope_id,
           kind,
           payload_json,
           origin_turn_id,
           origin_policy_version_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        input.sessionId,
        sequence,
        record.scopeType,
        record.scopeId,
        record.kind,
        JSON.stringify(record.payload),
        input.originTurnId,
        input.originPolicyVersionId
      );

      return {
        id,
        sessionId: input.sessionId,
        sequence,
        scopeType: record.scopeType,
        scopeId: record.scopeId,
        kind: record.kind,
        payload: record.payload,
        originTurnId: input.originTurnId,
        originPolicyVersionId: input.originPolicyVersionId,
        createdAt: ''
      } satisfies ProgressionRecord;
    });
  });

  return {
    appendBatch(input: Parameters<typeof appendBatchTx>[0]) {
      return appendBatchTx(input);
    },
    listBySession(sessionId: string): ProgressionRecord[] {
      const rows = db
        .prepare(
          `SELECT
             id,
             session_id AS sessionId,
             sequence,
             scope_type AS scopeType,
             scope_id AS scopeId,
             kind,
             payload_json AS payloadJson,
             origin_turn_id AS originTurnId,
             origin_policy_version_id AS originPolicyVersionId,
             created_at AS createdAt
           FROM progression_records
           WHERE session_id = ?
           ORDER BY sequence ASC`
        )
        .all(sessionId) as Array<{
        id: string;
        sessionId: string;
        sequence: number;
        scopeType: ProgressionScopeType;
        scopeId: string;
        kind: ProgressionRecordKind;
        payloadJson: string;
        originTurnId: string;
        originPolicyVersionId: number;
        createdAt: string;
      }>;

      return rows.map((row) => ({
        ...row,
        payload: JSON.parse(row.payloadJson) as Record<string, unknown>
      }));
    }
  };
}
```

Create `src/db/repositories/cadence-state-repository.ts`:

```ts
import type { GameDb } from '../database.js';
import type { ProgressionScopeType } from '../../cadence/types.js';

export function createCadenceStateRepository(db: GameDb) {
  return {
    upsertSession(input: {
      sessionId: string;
      activeEncounterId: string | null;
      activeTravelStateId: string | null;
      activeRestStateId: string | null;
      lastProgressionSequence: number;
    }) {
      db.prepare(
        `INSERT INTO session_cadence_state (
           session_id,
           active_encounter_id,
           active_travel_state_id,
           active_rest_state_id,
           last_progression_sequence
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           active_encounter_id = excluded.active_encounter_id,
           active_travel_state_id = excluded.active_travel_state_id,
           active_rest_state_id = excluded.active_rest_state_id,
           last_progression_sequence = excluded.last_progression_sequence`
      ).run(
        input.sessionId,
        input.activeEncounterId,
        input.activeTravelStateId,
        input.activeRestStateId,
        input.lastProgressionSequence
      );
    },
    getSession(sessionId: string) {
      return (
        db
          .prepare(
            `SELECT
               session_id AS sessionId,
               active_encounter_id AS activeEncounterId,
               active_travel_state_id AS activeTravelStateId,
               active_rest_state_id AS activeRestStateId,
               last_progression_sequence AS lastProgressionSequence
             FROM session_cadence_state
             WHERE session_id = ?`
          )
          .get(sessionId) as
          | {
              sessionId: string;
              activeEncounterId: string | null;
              activeTravelStateId: string | null;
              activeRestStateId: string | null;
              lastProgressionSequence: number;
            }
          | undefined
      ) ?? null;
    },
    addElapsed(input: {
      scopeType: ProgressionScopeType;
      scopeId: string;
      unit: string;
      amount: number;
    }) {
      db.prepare(
        `INSERT INTO progression_elapsed_state (
           scope_type,
           scope_id,
           unit,
           total_amount
         ) VALUES (?, ?, ?, ?)
         ON CONFLICT(scope_type, scope_id, unit) DO UPDATE SET
           total_amount = progression_elapsed_state.total_amount + excluded.total_amount`
      ).run(input.scopeType, input.scopeId, input.unit, input.amount);
    },
    getElapsed(input: {
      scopeType: ProgressionScopeType;
      scopeId: string;
      unit: string;
    }) {
      return (
        db
          .prepare(
            `SELECT
               scope_type AS scopeType,
               scope_id AS scopeId,
               unit,
               total_amount AS totalAmount
             FROM progression_elapsed_state
             WHERE scope_type = ? AND scope_id = ? AND unit = ?`
          )
          .get(input.scopeType, input.scopeId, input.unit) as
          | {
              scopeType: ProgressionScopeType;
              scopeId: string;
              unit: string;
              totalAmount: number;
            }
          | undefined
      ) ?? null;
    },
    listElapsedBySession(sessionId: string) {
      return db
        .prepare(
          `SELECT
             scope_type AS scopeType,
             scope_id AS scopeId,
             unit,
             total_amount AS totalAmount
           FROM progression_elapsed_state
           WHERE scope_id = ?
              OR scope_id IN (
                SELECT encounter_id
                FROM encounter_states
                WHERE session_id = ?
              )
           ORDER BY scope_type, scope_id, unit`
        )
        .all(sessionId, sessionId);
    },
    setCounter(input: {
      scopeType: ProgressionScopeType;
      scopeId: string;
      counterKey: string;
      value: number;
    }) {
      db.prepare(
        `INSERT INTO progression_counter_state (
           scope_type,
           scope_id,
           counter_key,
           value
         ) VALUES (?, ?, ?, ?)
         ON CONFLICT(scope_type, scope_id, counter_key) DO UPDATE SET
           value = excluded.value`
      ).run(input.scopeType, input.scopeId, input.counterKey, input.value);
    },
    getCounter(input: {
      scopeType: ProgressionScopeType;
      scopeId: string;
      counterKey: string;
    }) {
      return (
        db
          .prepare(
            `SELECT
               scope_type AS scopeType,
               scope_id AS scopeId,
               counter_key AS counterKey,
               value
             FROM progression_counter_state
             WHERE scope_type = ? AND scope_id = ? AND counter_key = ?`
          )
          .get(input.scopeType, input.scopeId, input.counterKey) as
          | {
              scopeType: ProgressionScopeType;
              scopeId: string;
              counterKey: string;
              value: number;
            }
          | undefined
      ) ?? null;
    },
    listCountersBySession(sessionId: string) {
      return db
        .prepare(
          `SELECT
             scope_type AS scopeType,
             scope_id AS scopeId,
             counter_key AS counterKey,
             value
           FROM progression_counter_state
           WHERE scope_id = ?
              OR scope_id IN (
                SELECT encounter_id
                FROM encounter_states
                WHERE session_id = ?
              )
           ORDER BY scope_type, scope_id, counter_key`
        )
        .all(sessionId, sessionId);
    },
    upsertEncounter(input: {
      encounterId: string;
      sessionId: string;
      status: 'active' | 'ended';
      activeCombatantId: string | null;
      activeTurnNumber: number;
      initiativeOrderVersion: number | null;
    }) {
      db.prepare(
        `INSERT INTO encounter_states (
           encounter_id,
           session_id,
           status,
           active_combatant_id,
           active_turn_number,
           initiative_order_version
         ) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(encounter_id) DO UPDATE SET
           status = excluded.status,
           active_combatant_id = excluded.active_combatant_id,
           active_turn_number = excluded.active_turn_number,
           initiative_order_version = excluded.initiative_order_version`
      ).run(
        input.encounterId,
        input.sessionId,
        input.status,
        input.activeCombatantId,
        input.activeTurnNumber,
        input.initiativeOrderVersion
      );
    },
    getEncounter(encounterId: string) {
      return (
        db
          .prepare(
            `SELECT
               encounter_id AS encounterId,
               session_id AS sessionId,
               status,
               active_combatant_id AS activeCombatantId,
               active_turn_number AS activeTurnNumber,
               initiative_order_version AS initiativeOrderVersion
             FROM encounter_states
             WHERE encounter_id = ?`
          )
          .get(encounterId) as
          | {
              encounterId: string;
              sessionId: string;
              status: 'active' | 'ended';
              activeCombatantId: string | null;
              activeTurnNumber: number;
              initiativeOrderVersion: number | null;
            }
          | undefined
      ) ?? null;
    },
    replaceCombatants(encounterId: string, combatants: Array<{
      combatantId: string;
      characterId: string | null;
      displayName: string;
      sideKey: string | null;
      participationStatus: 'active' | 'removed' | 'defeated';
      initiativeRank: number | null;
      initiativeScore: number | null;
      tieBreaker: number | null;
    }>) {
      db.prepare('DELETE FROM encounter_combatant_states WHERE encounter_id = ?').run(encounterId);

      for (const combatant of combatants) {
        db.prepare(
          `INSERT INTO encounter_combatant_states (
             combatant_id,
             encounter_id,
             character_id,
             display_name,
             side_key,
             participation_status,
             initiative_rank,
             initiative_score,
             tie_breaker
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          combatant.combatantId,
          encounterId,
          combatant.characterId,
          combatant.displayName,
          combatant.sideKey,
          combatant.participationStatus,
          combatant.initiativeRank,
          combatant.initiativeScore,
          combatant.tieBreaker
        );
      }
    },
    listEncounterCombatants(encounterId: string) {
      return db
        .prepare(
          `SELECT
             combatant_id AS combatantId,
             encounter_id AS encounterId,
             character_id AS characterId,
             display_name AS displayName,
             side_key AS sideKey,
             participation_status AS participationStatus,
             initiative_rank AS initiativeRank,
             initiative_score AS initiativeScore,
             tie_breaker AS tieBreaker
           FROM encounter_combatant_states
           WHERE encounter_id = ?
           ORDER BY initiative_rank, display_name, combatant_id`
        )
        .all(encounterId);
    },
    replaceCombatantSlots(encounterId: string, combatantId: string, slots: Array<{
      slotKey: string;
      state: 'open' | 'consumed' | 'unavailable';
    }>) {
      db.prepare(
        'DELETE FROM combatant_slot_states WHERE encounter_id = ? AND combatant_id = ?'
      ).run(encounterId, combatantId);

      for (const slot of slots) {
        db.prepare(
          `INSERT INTO combatant_slot_states (
             encounter_id,
             combatant_id,
             slot_key,
             state
           ) VALUES (?, ?, ?, ?)`
        ).run(encounterId, combatantId, slot.slotKey, slot.state);
      }
    },
    listCombatantSlots(encounterId: string, combatantId: string) {
      return db
        .prepare(
          `SELECT
             slot_key AS slotKey,
             state
           FROM combatant_slot_states
           WHERE encounter_id = ? AND combatant_id = ?
           ORDER BY slot_key`
        )
        .all(encounterId, combatantId);
    },
    upsertTravelState(input: {
      travelStateId: string;
      sessionId: string;
      paceId: string;
      status: 'active' | 'ended';
      metadataJson: string;
    }) {
      db.prepare(
        `INSERT INTO travel_states (
           travel_state_id,
           session_id,
           pace_id,
           status,
           metadata_json
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(travel_state_id) DO UPDATE SET
           pace_id = excluded.pace_id,
           status = excluded.status,
           metadata_json = excluded.metadata_json`
      ).run(
        input.travelStateId,
        input.sessionId,
        input.paceId,
        input.status,
        input.metadataJson
      );
    },
    getActiveTravelState(sessionId: string) {
      return (
        db
          .prepare(
            `SELECT
               travel_state_id AS travelStateId,
               session_id AS sessionId,
               pace_id AS paceId,
               status,
               metadata_json AS metadataJson
             FROM travel_states
             WHERE session_id = ? AND status = 'active'
             ORDER BY travel_state_id DESC
             LIMIT 1`
          )
          .get(sessionId) as
          | {
              travelStateId: string;
              sessionId: string;
              paceId: string;
              status: 'active' | 'ended';
              metadataJson: string;
            }
          | undefined
      ) ?? null;
    },
    upsertRestState(input: {
      restStateId: string;
      sessionId: string;
      restKindId: string;
      status: 'in_progress' | 'completed' | 'interrupted';
      metadataJson: string;
    }) {
      db.prepare(
        `INSERT INTO rest_states (
           rest_state_id,
           session_id,
           rest_kind_id,
           status,
           metadata_json
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(rest_state_id) DO UPDATE SET
           rest_kind_id = excluded.rest_kind_id,
           status = excluded.status,
           metadata_json = excluded.metadata_json`
      ).run(
        input.restStateId,
        input.sessionId,
        input.restKindId,
        input.status,
        input.metadataJson
      );
    },
    getActiveRestState(sessionId: string) {
      return (
        db
          .prepare(
            `SELECT
               rest_state_id AS restStateId,
               session_id AS sessionId,
               rest_kind_id AS restKindId,
               status,
               metadata_json AS metadataJson
             FROM rest_states
             WHERE session_id = ? AND status = 'in_progress'
             ORDER BY rest_state_id DESC
             LIMIT 1`
          )
          .get(sessionId) as
          | {
              restStateId: string;
              sessionId: string;
              restKindId: string;
              status: 'in_progress' | 'completed' | 'interrupted';
              metadataJson: string;
            }
          | undefined
      ) ?? null;
    }
  };
}
```

- [ ] **Step 4: Run the targeted tests and make sure they pass**

Run:

```bash
npm test -- tests/db/progression-repositories.test.ts tests/db/game-db.test.ts
```

Expected: PASS with the new migration applied and repository coverage green.

- [ ] **Step 5: Commit**

```bash
git add src/db/migrations/0009_progression_and_cadence.sql src/db/repositories/progression-repository.ts src/db/repositories/cadence-state-repository.ts tests/db/progression-repositories.test.ts tests/db/game-db.test.ts
git commit -m "feat: add progression and cadence persistence"
```

## Task 3: Project Read Models And Build Cadence Snapshots

**Files:**
- Create: `src/cadence/projector.ts`
- Create: `tests/cadence/projector.test.ts`

- [ ] **Step 1: Write the failing projector test**

Create `tests/cadence/projector.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';
import { createCadenceStateRepository } from '../../src/db/repositories/cadence-state-repository.js';
import { createCadenceProjector } from '../../src/cadence/projector.js';

const cadenceDefinitions = {
  initiative: {
    mode: 'manual' as const,
    ties: 'stable' as const
  },
  counters: [{ id: 'round' }],
  actionSlots: [
    { id: 'main', refreshOn: ['turn_started'] as const },
    { id: 'response', refreshOn: ['round_advanced'] as const }
  ],
  travelPaces: [{ id: 'steady' }, { id: 'cautious' }],
  restKinds: [{ id: 'breather', completionRecoveries: ['breather'] }]
};

describe('createCadenceProjector', () => {
  it('projects combat, elapsed, counter, travel, and rest state from progression records', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const cadenceState = createCadenceStateRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    const projector = createCadenceProjector({
      state: cadenceState,
      cadenceDefinitions
    });

    projector.applyRecords(sessionId, [
      {
        id: 'rec_1',
        sessionId,
        sequence: 1,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'combat_started',
        payload: { encounterId: 'enc_1' },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:00.000Z'
      },
      {
        id: 'rec_2',
        sessionId,
        sequence: 2,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'combatant_added',
        payload: {
          combatantId: 'pc_1',
          displayName: 'Nim',
          sideKey: 'party',
          characterId: 'pc_1'
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:01.000Z'
      },
      {
        id: 'rec_3',
        sessionId,
        sequence: 3,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'initiative_order_set',
        payload: {
          order: [
            {
              combatantId: 'pc_1',
              rank: 1,
              score: 14
            }
          ]
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:02.000Z'
      },
      {
        id: 'rec_4',
        sessionId,
        sequence: 4,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'round_advanced',
        payload: {
          counterKey: 'round',
          amount: 1
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:03.000Z'
      },
      {
        id: 'rec_5',
        sessionId,
        sequence: 5,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'turn_started',
        payload: {
          combatantId: 'pc_1',
          turnNumber: 1
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:04.000Z'
      },
      {
        id: 'rec_6',
        sessionId,
        sequence: 6,
        scopeType: 'combatant',
        scopeId: 'pc_1',
        kind: 'action_slot_opened',
        payload: {
          encounterId: 'enc_1',
          combatantId: 'pc_1',
          slotKey: 'main'
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:05.000Z'
      },
      {
        id: 'rec_7',
        sessionId,
        sequence: 7,
        scopeType: 'session',
        scopeId: sessionId,
        kind: 'time_advanced',
        payload: {
          unit: 'minute',
          amount: 10
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:06.000Z'
      },
      {
        id: 'rec_8',
        sessionId,
        sequence: 8,
        scopeType: 'session',
        scopeId: sessionId,
        kind: 'travel_pace_set',
        payload: {
          travelStateId: 'travel_1',
          paceId: 'cautious'
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:07.000Z'
      },
      {
        id: 'rec_9',
        sessionId,
        sequence: 9,
        scopeType: 'session',
        scopeId: sessionId,
        kind: 'rest_started',
        payload: {
          restStateId: 'rest_1',
          restKindId: 'breather',
          characterIds: ['pc_1']
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:08.000Z'
      }
    ]);

    expect(projector.buildSnapshot(sessionId)).toMatchObject({
      activeEncounter: {
        encounterId: 'enc_1',
        activeCombatantId: 'pc_1',
        activeTurnNumber: 1,
        primaryCounter: {
          counterKey: 'round',
          value: 1
        },
        combatants: [
          expect.objectContaining({
            combatantId: 'pc_1',
            displayName: 'Nim',
            initiativeRank: 1,
            initiativeScore: 14
          })
        ],
        activeCombatantSlots: [
          {
            slotKey: 'main',
            state: 'open'
          }
        ]
      },
      activeTravel: {
        paceId: 'cautious'
      },
      activeRest: {
        restKindId: 'breather',
        status: 'in_progress'
      },
      elapsed: [
        {
          scopeType: 'session',
          scopeId: sessionId,
          unit: 'minute',
          totalAmount: 10
        }
      ],
      counters: [
        {
          scopeType: 'encounter',
          scopeId: 'enc_1',
          counterKey: 'round',
          value: 1
        }
      ]
    });
  });
});
```

- [ ] **Step 2: Run the targeted test to verify it fails**

Run:

```bash
npm test -- tests/cadence/projector.test.ts
```

Expected: FAIL because `src/cadence/projector.ts` does not exist.

- [ ] **Step 3: Implement the cadence projector and snapshot builder**

Create `src/cadence/projector.ts`:

```ts
import type { CadenceDefinitionsDocument, CadenceSnapshot, ProgressionRecord } from './types.js';

type CadenceStateRepo = {
  getSession(sessionId: string): {
    sessionId: string;
    activeEncounterId: string | null;
    activeTravelStateId: string | null;
    activeRestStateId: string | null;
    lastProgressionSequence: number;
  } | null;
  upsertSession(input: {
    sessionId: string;
    activeEncounterId: string | null;
    activeTravelStateId: string | null;
    activeRestStateId: string | null;
    lastProgressionSequence: number;
  }): void;
  addElapsed(input: { scopeType: 'session' | 'encounter' | 'combatant' | 'character'; scopeId: string; unit: string; amount: number }): void;
  getElapsed(input: { scopeType: 'session' | 'encounter' | 'combatant' | 'character'; scopeId: string; unit: string }): { totalAmount: number } | null;
  listElapsedBySession(sessionId: string): CadenceSnapshot['elapsed'];
  setCounter(input: { scopeType: 'session' | 'encounter' | 'combatant' | 'character'; scopeId: string; counterKey: string; value: number }): void;
  getCounter(input: { scopeType: 'session' | 'encounter' | 'combatant' | 'character'; scopeId: string; counterKey: string }): { value: number } | null;
  listCountersBySession(sessionId: string): CadenceSnapshot['counters'];
  upsertEncounter(input: {
    encounterId: string;
    sessionId: string;
    status: 'active' | 'ended';
    activeCombatantId: string | null;
    activeTurnNumber: number;
    initiativeOrderVersion: number | null;
  }): void;
  getEncounter(encounterId: string): {
    encounterId: string;
    sessionId: string;
    status: 'active' | 'ended';
    activeCombatantId: string | null;
    activeTurnNumber: number;
    initiativeOrderVersion: number | null;
  } | null;
  listEncounterCombatants(encounterId: string): Array<{
    combatantId: string;
    characterId: string | null;
    displayName: string;
    sideKey: string | null;
    participationStatus: 'active' | 'removed' | 'defeated';
    initiativeRank: number | null;
    initiativeScore: number | null;
    tieBreaker: number | null;
  }>;
  replaceCombatants(encounterId: string, combatants: Array<{
    combatantId: string;
    characterId: string | null;
    displayName: string;
    sideKey: string | null;
    participationStatus: 'active' | 'removed' | 'defeated';
    initiativeRank: number | null;
    initiativeScore: number | null;
    tieBreaker: number | null;
  }>): void;
  replaceCombatantSlots(encounterId: string, combatantId: string, slots: Array<{
    slotKey: string;
    state: 'open' | 'consumed' | 'unavailable';
  }>): void;
  listCombatantSlots(encounterId: string, combatantId: string): Array<{
    slotKey: string;
    state: 'open' | 'consumed' | 'unavailable';
  }>;
  upsertTravelState(input: {
    travelStateId: string;
    sessionId: string;
    paceId: string;
    status: 'active' | 'ended';
    metadataJson: string;
  }): void;
  getActiveTravelState(sessionId: string): {
    paceId: string;
  } | null;
  upsertRestState(input: {
    restStateId: string;
    sessionId: string;
    restKindId: string;
    status: 'in_progress' | 'completed' | 'interrupted';
    metadataJson: string;
  }): void;
  getActiveRestState(sessionId: string): {
    restKindId: string;
    status: 'in_progress' | 'completed' | 'interrupted';
  } | null;
};

export function createCadenceProjector(input: {
  state: CadenceStateRepo;
  cadenceDefinitions: CadenceDefinitionsDocument;
}) {
  function upsertSession(sessionId: string, patch: Partial<{
    activeEncounterId: string | null;
    activeTravelStateId: string | null;
    activeRestStateId: string | null;
    lastProgressionSequence: number;
  }>) {
    const current = input.state.getSession(sessionId) ?? {
      sessionId,
      activeEncounterId: null,
      activeTravelStateId: null,
      activeRestStateId: null,
      lastProgressionSequence: 0
    };

    input.state.upsertSession({
      ...current,
      ...patch
    });
  }

  function applyRecord(record: ProgressionRecord) {
    upsertSession(record.sessionId, {
      lastProgressionSequence: record.sequence
    });

    switch (record.kind) {
      case 'combat_started':
        input.state.upsertEncounter({
          encounterId: record.scopeId,
          sessionId: record.sessionId,
          status: 'active',
          activeCombatantId: null,
          activeTurnNumber: 0,
          initiativeOrderVersion: null
        });
        upsertSession(record.sessionId, {
          activeEncounterId: record.scopeId
        });
        return;
      case 'combat_ended': {
        const encounter = input.state.getEncounter(record.scopeId);
        if (!encounter) {
          throw new Error(`Encounter not found: ${record.scopeId}`);
        }

        input.state.upsertEncounter({
          ...encounter,
          status: 'ended',
          activeCombatantId: null
        });
        upsertSession(record.sessionId, {
          activeEncounterId: null
        });
        return;
      }
      case 'combatant_added': {
        const encounter = input.state.getEncounter(record.scopeId);
        const payload = record.payload as {
          combatantId: string;
          displayName: string;
          characterId?: string;
          sideKey?: string;
        };

        input.state.replaceCombatants(record.scopeId, [
          ...input.state.listEncounterCombatants(record.scopeId),
          {
            combatantId: payload.combatantId,
            characterId: payload.characterId ?? null,
            displayName: payload.displayName,
            sideKey: payload.sideKey ?? null,
            participationStatus: 'active',
            initiativeRank: null,
            initiativeScore: null,
            tieBreaker: null
          }
        ]);
        if (encounter) {
          input.state.upsertEncounter(encounter);
        }
        return;
      }
      case 'combatant_removed':
        input.state.replaceCombatants(
          record.scopeId,
          input.state
            .listEncounterCombatants(record.scopeId)
            .map((combatant) =>
              combatant.combatantId === String(record.payload.combatantId)
                ? { ...combatant, participationStatus: 'removed' as const }
                : combatant
            )
        );
        return;
      case 'initiative_order_set':
        input.state.replaceCombatants(
          record.scopeId,
          input.state.listEncounterCombatants(record.scopeId).map((combatant) => {
            const orderEntry = (record.payload.order as Array<{
              combatantId: string;
              rank: number;
              score?: number;
              tieBreaker?: number;
            }>).find((entry) => entry.combatantId === combatant.combatantId);

            return {
              ...combatant,
              initiativeRank: orderEntry?.rank ?? null,
              initiativeScore: orderEntry?.score ?? null,
              tieBreaker: orderEntry?.tieBreaker ?? null
            };
          })
        );
        input.state.upsertEncounter({
          ...(input.state.getEncounter(record.scopeId) ?? {
            encounterId: record.scopeId,
            sessionId: record.sessionId,
            status: 'active',
            activeCombatantId: null,
            activeTurnNumber: 0,
            initiativeOrderVersion: 0
          }),
          initiativeOrderVersion:
            ((input.state.getEncounter(record.scopeId)?.initiativeOrderVersion ?? 0) + 1)
        });
        return;
      case 'round_advanced': {
        const counterKey = String(record.payload.counterKey);
        const amount = Number(record.payload.amount);
        const current = input.state.getCounter({
          scopeType: 'encounter',
          scopeId: record.scopeId,
          counterKey
        });
        input.state.setCounter({
          scopeType: 'encounter',
          scopeId: record.scopeId,
          counterKey,
          value: (current?.value ?? 0) + amount
        });
        return;
      }
      case 'turn_started': {
        const encounter = input.state.getEncounter(record.scopeId);
        if (!encounter) {
          throw new Error(`Encounter not found: ${record.scopeId}`);
        }

        input.state.upsertEncounter({
          ...encounter,
          activeCombatantId: String(record.payload.combatantId),
          activeTurnNumber: Number(record.payload.turnNumber)
        });
        return;
      }
      case 'turn_ended':
        return;
      case 'action_slot_opened':
      case 'action_slot_consumed': {
        const encounterId = String(record.payload.encounterId);
        const combatantId = String(record.payload.combatantId);
        const slotKey = String(record.payload.slotKey);
        const existing = input.state.listCombatantSlots(encounterId, combatantId);
        const nextState = record.kind === 'action_slot_opened' ? 'open' : 'consumed';

        input.state.replaceCombatantSlots(encounterId, combatantId, [
          ...existing.filter((slot) => slot.slotKey !== slotKey),
          { slotKey, state: nextState }
        ]);
        return;
      }
      case 'time_advanced':
        input.state.addElapsed({
          scopeType: 'session',
          scopeId: record.sessionId,
          unit: String(record.payload.unit),
          amount: Number(record.payload.amount)
        });
        return;
      case 'travel_pace_set':
        input.state.upsertTravelState({
          travelStateId: String(record.payload.travelStateId),
          sessionId: record.sessionId,
          paceId: String(record.payload.paceId),
          status: 'active',
          metadataJson: JSON.stringify(record.payload)
        });
        upsertSession(record.sessionId, {
          activeTravelStateId: String(record.payload.travelStateId)
        });
        return;
      case 'rest_started':
        input.state.upsertRestState({
          restStateId: String(record.payload.restStateId),
          sessionId: record.sessionId,
          restKindId: String(record.payload.restKindId),
          status: 'in_progress',
          metadataJson: JSON.stringify(record.payload)
        });
        upsertSession(record.sessionId, {
          activeRestStateId: String(record.payload.restStateId)
        });
        return;
      case 'rest_completed':
        input.state.upsertRestState({
          restStateId: String(record.payload.restStateId),
          sessionId: record.sessionId,
          restKindId: String(record.payload.restKindId),
          status: 'completed',
          metadataJson: JSON.stringify(record.payload)
        });
        upsertSession(record.sessionId, {
          activeRestStateId: null
        });
        return;
      case 'rest_interrupted':
        input.state.upsertRestState({
          restStateId: String(record.payload.restStateId),
          sessionId: record.sessionId,
          restKindId: String(record.payload.restKindId),
          status: 'interrupted',
          metadataJson: JSON.stringify(record.payload)
        });
        upsertSession(record.sessionId, {
          activeRestStateId: null
        });
        return;
      default:
        throw new Error(`Unsupported progression record kind: ${(record as { kind: string }).kind}`);
    }
  }

  return {
    applyRecords(sessionId: string, records: ProgressionRecord[]) {
      upsertSession(sessionId, {});

      for (const record of records) {
        applyRecord(record);
      }
    },
    buildSnapshot(sessionId: string): CadenceSnapshot {
      const session = input.state.getSession(sessionId);
      const activeEncounter = session?.activeEncounterId
        ? input.state.getEncounter(session.activeEncounterId)
        : null;
      const round = activeEncounter
        ? input.state.getCounter({
            scopeType: 'encounter',
            scopeId: activeEncounter.encounterId,
            counterKey: 'round'
          })?.value ?? null
        : null;

      return {
        activeEncounter: activeEncounter
          ? {
              encounterId: activeEncounter.encounterId,
              activeCombatantId: activeEncounter.activeCombatantId,
              activeTurnNumber: activeEncounter.activeTurnNumber,
              round,
              combatants: input.state.listEncounterCombatants(activeEncounter.encounterId).map(
                (combatant) => ({
                  combatantId: combatant.combatantId,
                  displayName: combatant.displayName,
                  ...(combatant.sideKey ? { sideKey: combatant.sideKey } : {}),
                  ...(combatant.initiativeRank !== null
                    ? { initiativeRank: combatant.initiativeRank }
                    : {}),
                  ...(combatant.initiativeScore !== null
                    ? { initiativeScore: combatant.initiativeScore }
                    : {}),
                  participationStatus: combatant.participationStatus
                })
              ),
              activeCombatantSlots: activeEncounter.activeCombatantId
                ? input.state.listCombatantSlots(
                    activeEncounter.encounterId,
                    activeEncounter.activeCombatantId
                  )
                : []
            }
          : null,
        activeTravel: input.state.getActiveTravelState(sessionId),
        activeRest: input.state.getActiveRestState(sessionId),
        elapsed: input.state.listElapsedBySession(sessionId),
        counters: input.state.listCountersBySession(sessionId)
      };
    }
  };
}
```

- [ ] **Step 4: Run the targeted test and make sure it passes**

Run:

```bash
npm test -- tests/cadence/projector.test.ts
```

Expected: PASS with the projected encounter, elapsed, counter, travel, and rest state snapshot.

- [ ] **Step 5: Commit**

```bash
git add src/cadence/projector.ts tests/cadence/projector.test.ts
git commit -m "feat: project cadence read models"
```

## Task 4: Implement Combat Progression Commands And Slot Accounting

**Files:**
- Create: `src/cadence/service.ts`
- Create: `tests/cadence/service.test.ts`

- [ ] **Step 1: Write the failing combat progression service tests**

Create `tests/cadence/service.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';
import { createTurnRepository } from '../../src/db/repositories/turn-repository.js';
import { createEventLog } from '../../src/memory/event-log.js';
import { createProgressionRepository } from '../../src/db/repositories/progression-repository.js';
import { createCadenceStateRepository } from '../../src/db/repositories/cadence-state-repository.js';
import { createCadenceProjector } from '../../src/cadence/projector.js';
import { createCadenceService } from '../../src/cadence/service.js';

function seedCadenceService() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const sessions = createSessionRepository(db);
  const turns = createTurnRepository(db);
  const eventLog = createEventLog(db);
  const progression = createProgressionRepository(db);
  const cadenceState = createCadenceStateRepository(db);
  const cadenceDefinitions = {
    initiative: {
      mode: 'manual' as const,
      ties: 'stable' as const
    },
    counters: [{ id: 'round' }],
    actionSlots: [
      { id: 'main', refreshOn: ['turn_started'] as const },
      { id: 'response', refreshOn: ['round_advanced'] as const }
    ],
    travelPaces: [{ id: 'steady' }, { id: 'cautious' }],
    restKinds: [{ id: 'breather', completionRecoveries: ['breather'] }]
  };
  const projector = createCadenceProjector({
    state: cadenceState,
    cadenceDefinitions
  });
  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo',
    activePolicyVersion: 1
  });
  const sessionId = sessions.create({
    campaignId,
    title: 'Session 1'
  });
  const turn = turns.start({
    sessionId,
    policyVersionId: 1
  });
  const effectService = {
    evaluateEffectExpiry: vi.fn(() => ({
      expiringEffectIds: [],
      durationUpdates: []
    })),
    expireEffects: vi.fn(() => ({
      expiredEffectIds: [],
      durationUpdates: [],
      reasonCode: 'cadence_progressed'
    }))
  };
  const recoveryService = {
    applyRecovery: vi.fn(() => ({
      characterId: 'pc_1',
      recoveryId: 'breather',
      reasonCode: 'rest_completed',
      resourceChanges: [],
      effectChanges: []
    }))
  };
  const service = createCadenceService({
    sessionId,
    progression,
    cadenceState,
    projector,
    cadenceDefinitions,
    eventLog,
    listCharacterIds: () => ['pc_1'],
    effectService,
    recoveryService,
    getEventMetadata: () => ({
      turnId: turn.id,
      policyVersionId: 1
    }),
    transaction: <T>(work: () => T) => db.transaction(work)()
  });

  return {
    service,
    progression,
    cadenceState,
    effectService,
    recoveryService,
    eventLog,
    sessionId,
    turnId: turn.id
  };
}

describe('createCadenceService combat commands', () => {
  it('starts combat as one ordered progression batch and opens initial slots', async () => {
    const { service, progression, sessionId } = seedCadenceService();

    const result = await service.execute({
      kind: 'start_combat',
      encounterId: 'enc_1',
      counterKey: 'round',
      combatants: [
        {
          combatantId: 'pc_1',
          displayName: 'Nim',
          characterId: 'pc_1',
          sideKey: 'party'
        },
        {
          combatantId: 'npc_1',
          displayName: 'Bandit',
          sideKey: 'foes'
        }
      ],
      initiativeOrder: [
        { combatantId: 'pc_1', rank: 1, score: 15 },
        { combatantId: 'npc_1', rank: 2, score: 12 }
      ],
      activeCombatantId: 'pc_1'
    });

    expect(result.ok).toBe(true);
    expect(result.cadence.activeEncounter).toMatchObject({
      encounterId: 'enc_1',
      activeCombatantId: 'pc_1',
      activeTurnNumber: 1,
      primaryCounter: {
        counterKey: 'round',
        value: 1
      },
      activeCombatantSlots: expect.arrayContaining([
        { slotKey: 'main', state: 'open' },
        { slotKey: 'response', state: 'open' }
      ])
    });
    expect(progression.listBySession(sessionId).map((record) => record.kind)).toEqual([
      'combat_started',
      'combatant_added',
      'combatant_added',
      'initiative_order_set',
      'round_advanced',
      'turn_started',
      'action_slot_opened',
      'action_slot_opened'
    ]);
  });

  it('rejects consuming a slot that is not currently open', async () => {
    const { service } = seedCadenceService();

    await service.execute({
      kind: 'start_combat',
      encounterId: 'enc_1',
      counterKey: 'round',
      combatants: [
        {
          combatantId: 'pc_1',
          displayName: 'Nim',
          characterId: 'pc_1',
          sideKey: 'party'
        }
      ],
      initiativeOrder: [{ combatantId: 'pc_1', rank: 1, score: 15 }],
      activeCombatantId: 'pc_1'
    });
    await service.execute({
      kind: 'consume_action_slot',
      encounterId: 'enc_1',
      combatantId: 'pc_1',
      slotKey: 'main'
    });

    await expect(
      service.execute({
        kind: 'consume_action_slot',
        encounterId: 'enc_1',
        combatantId: 'pc_1',
        slotKey: 'main'
      })
    ).rejects.toThrow(/Slot is not open: main/);
  });
});
```

- [ ] **Step 2: Run the targeted test to verify it fails**

Run:

```bash
npm test -- tests/cadence/service.test.ts
```

Expected: FAIL because `src/cadence/service.ts` does not exist.

- [ ] **Step 3: Implement the combat progression command surface**

Create `src/cadence/service.ts`:

```ts
import { randomUUID } from 'node:crypto';
import type { CadenceCommand, CadenceDefinitionsDocument, CadenceDerivedContext, CadenceMutationResult, ProgressionRecord } from './types.js';

type ProgressionRepository = {
  appendBatch(input: {
    sessionId: string;
    originTurnId: string;
    originPolicyVersionId: number;
    records: Array<{
      scopeType: 'session' | 'encounter' | 'combatant' | 'character';
      scopeId: string;
      kind: ProgressionRecord['kind'];
      payload: Record<string, unknown>;
    }>;
  }): ProgressionRecord[];
};

type CadenceProjector = {
  applyRecords(sessionId: string, records: ProgressionRecord[]): void;
  buildSnapshot(sessionId: string): CadenceMutationResult['cadence'];
};

type CadenceStateRepository = {
  getEncounter(encounterId: string): {
    encounterId: string;
    sessionId: string;
    status: 'active' | 'ended';
    activeCombatantId: string | null;
    activeTurnNumber: number;
    initiativeOrderVersion: number | null;
  } | null;
  listCombatantSlots(encounterId: string, combatantId: string): Array<{
    slotKey: string;
    state: 'open' | 'consumed' | 'unavailable';
  }>;
  getActiveRestState(sessionId: string): {
    restStateId: string;
    restKindId: string;
    status: 'in_progress' | 'completed' | 'interrupted';
    metadataJson: string;
  } | null;
};

export function createCadenceService(input: {
  sessionId: string;
  progression: ProgressionRepository;
  cadenceState: CadenceStateRepository;
  projector: CadenceProjector;
  cadenceDefinitions: CadenceDefinitionsDocument;
  eventLog: {
    append(
      sessionId: string,
      kind: string,
      payload: unknown,
      visibility?: import('../audit/types.js').Visibility,
      metadata?: { turnId?: string; policyVersionId?: number }
    ): number;
  };
  listCharacterIds: () => string[];
  effectService: {
    evaluateEffectExpiry(input: { characterId: string; context: import('../character-state/effect-state-service.js').EffectExpiryContext }): {
      expiringEffectIds: string[];
      durationUpdates: Array<{ effectStateId: string; duration: import('../character-state/effect-state-service.js').RuntimeDuration }>;
    };
    expireEffects(input: {
      effectStateIds: string[];
      durationUpdates: Array<{ effectStateId: string; duration: import('../character-state/effect-state-service.js').RuntimeDuration }>;
      reasonCode: string;
    }): unknown;
  };
  recoveryService: {
    applyRecovery(input: {
      characterId: string;
      recoveryId: string;
      context: import('../character-state/recovery-service.js').RecoveryContext;
      reasonCode: string;
    }): unknown;
  };
  getEventMetadata: () => { turnId: string; policyVersionId: number } | undefined;
  transaction: <T>(work: () => T) => T;
}) {
  function getMetadata() {
    const metadata = input.getEventMetadata();

    if (!metadata) {
      throw new Error('Cadence mutations require active turn metadata');
    }

    return metadata;
  }

  function slotOpenRecords(encounterId: string, combatantId: string, refreshOn: 'combat_started' | 'turn_started' | 'round_advanced') {
    return input.cadenceDefinitions.actionSlots
      .filter((slot) => slot.refreshOn.includes(refreshOn))
      .map((slot) => ({
        scopeType: 'combatant' as const,
        scopeId: combatantId,
        kind: 'action_slot_opened' as const,
        payload: {
          encounterId,
          combatantId,
          slotKey: slot.id
        }
      }));
  }

  function commit(records: Array<{
    scopeType: 'session' | 'encounter' | 'combatant' | 'character';
    scopeId: string;
    kind: ProgressionRecord['kind'];
    payload: Record<string, unknown>;
  }>, derivedContexts: CadenceDerivedContext[] = []): CadenceMutationResult {
    return input.transaction(() => {
      const metadata = getMetadata();
      const committed = input.progression.appendBatch({
        sessionId: input.sessionId,
        originTurnId: metadata.turnId,
        originPolicyVersionId: metadata.policyVersionId,
        records
      });

      input.projector.applyRecords(input.sessionId, committed);
      input.eventLog.append(
        input.sessionId,
        'progression_committed',
        {
          committedRecords: committed.map((record) => ({
            id: record.id,
            kind: record.kind,
            scopeType: record.scopeType,
            scopeId: record.scopeId
          })),
          derivedContexts
        },
        'public',
        metadata
      );

      return {
        ok: true,
        cadence: input.projector.buildSnapshot(input.sessionId),
        committedRecords: committed.map((record) => ({
          id: record.id,
          kind: record.kind,
          scopeType: record.scopeType,
          scopeId: record.scopeId
        })),
        derivedContexts
      };
    });
  }

  function assertEncounter(encounterId: string) {
    const encounter = input.cadenceState.getEncounter(encounterId);

    if (!encounter || encounter.status !== 'active') {
      throw new Error(`Active encounter not found: ${encounterId}`);
    }

    return encounter;
  }

  function assertOpenSlot(encounterId: string, combatantId: string, slotKey: string) {
    const slot = input.cadenceState
      .listCombatantSlots(encounterId, combatantId)
      .find((entry) => entry.slotKey === slotKey);

    if (!slot || slot.state !== 'open') {
      throw new Error(`Slot is not open: ${slotKey}`);
    }
  }

  return {
    getCadenceState() {
      return input.projector.buildSnapshot(input.sessionId);
    },
    async execute(command: CadenceCommand): Promise<CadenceMutationResult> {
      switch (command.kind) {
        case 'start_combat': {
          const encounterId = command.encounterId ?? randomUUID();

          return commit([
            {
              scopeType: 'encounter',
              scopeId: encounterId,
              kind: 'combat_started',
              payload: { encounterId }
            },
            ...command.combatants.map((combatant) => ({
              scopeType: 'encounter' as const,
              scopeId: encounterId,
              kind: 'combatant_added' as const,
              payload: combatant
            })),
            {
              scopeType: 'encounter',
              scopeId: encounterId,
              kind: 'initiative_order_set',
              payload: {
                order: command.initiativeOrder
              }
            },
            {
              scopeType: 'encounter',
              scopeId: encounterId,
              kind: 'round_advanced',
              payload: {
                counterKey: command.counterKey,
                amount: 1
              }
            },
            {
              scopeType: 'encounter',
              scopeId: encounterId,
              kind: 'turn_started',
              payload: {
                combatantId: command.activeCombatantId,
                turnNumber: 1
              }
            },
            ...slotOpenRecords(encounterId, command.activeCombatantId, 'turn_started'),
            ...slotOpenRecords(encounterId, command.activeCombatantId, 'round_advanced')
          ]);
        }
        case 'end_combat':
          assertEncounter(command.encounterId);
          return commit([
            {
              scopeType: 'encounter',
              scopeId: command.encounterId,
              kind: 'combat_ended',
              payload: {
                encounterId: command.encounterId
              }
            }
          ]);
        case 'add_combatant':
          assertEncounter(command.encounterId);
          return commit([
            {
              scopeType: 'encounter',
              scopeId: command.encounterId,
              kind: 'combatant_added',
              payload: command
            }
          ]);
        case 'remove_combatant':
          assertEncounter(command.encounterId);
          return commit([
            {
              scopeType: 'encounter',
              scopeId: command.encounterId,
              kind: 'combatant_removed',
              payload: {
                combatantId: command.combatantId
              }
            }
          ]);
        case 'set_initiative_order':
          assertEncounter(command.encounterId);
          return commit([
            {
              scopeType: 'encounter',
              scopeId: command.encounterId,
              kind: 'initiative_order_set',
              payload: {
                order: command.order
              }
            }
          ]);
        case 'advance_round':
          assertEncounter(command.encounterId);
          return commit([
            {
              scopeType: 'encounter',
              scopeId: command.encounterId,
              kind: 'round_advanced',
              payload: {
                counterKey: command.counterKey,
                amount: command.amount
              }
            }
          ]);
        case 'start_combat_turn':
          assertEncounter(command.encounterId);
          return commit([
            {
              scopeType: 'encounter',
              scopeId: command.encounterId,
              kind: 'turn_started',
              payload: {
                combatantId: command.combatantId,
                turnNumber: command.turnNumber
              }
            },
            ...slotOpenRecords(command.encounterId, command.combatantId, 'turn_started')
          ]);
        case 'end_combat_turn':
          assertEncounter(command.encounterId);
          return commit([
            {
              scopeType: 'encounter',
              scopeId: command.encounterId,
              kind: 'turn_ended',
              payload: {
                combatantId: command.combatantId,
                turnNumber: command.turnNumber
              }
            }
          ]);
        case 'consume_action_slot':
          assertEncounter(command.encounterId);
          assertOpenSlot(command.encounterId, command.combatantId, command.slotKey);
          return commit([
            {
              scopeType: 'combatant',
              scopeId: command.combatantId,
              kind: 'action_slot_consumed',
              payload: {
                encounterId: command.encounterId,
                combatantId: command.combatantId,
                slotKey: command.slotKey
              }
            }
          ]);
        default:
          throw new Error(`Unsupported cadence command in combat slice: ${(command as { kind: string }).kind}`);
      }
    }
  };
}
```

- [ ] **Step 4: Run the targeted test and make sure it passes**

Run:

```bash
npm test -- tests/cadence/service.test.ts
```

Expected: PASS for combat start ordering and slot-consumption validation.

- [ ] **Step 5: Commit**

```bash
git add src/cadence/service.ts tests/cadence/service.test.ts
git commit -m "feat: add combat cadence service"
```

## Task 5: Add Time, Travel, Rest, And Epic 4 Progression Integration

**Files:**
- Modify: `src/cadence/service.ts`
- Modify: `tests/cadence/service.test.ts`

- [ ] **Step 1: Extend the service test with time and rest integration cases**

Append these tests to `tests/cadence/service.test.ts`:

```ts
  it('derives elapsed-time expiry contexts when time advances', async () => {
    const { service, effectService } = seedCadenceService();

    await service.execute({
      kind: 'advance_time',
      unit: 'minute',
      amount: 10
    });

    expect(effectService.evaluateEffectExpiry).toHaveBeenCalledWith({
      characterId: 'pc_1',
      context: {
        kind: 'elapsed_time',
        unit: 'minute',
        amount: 10
      }
    });
    expect(effectService.expireEffects).toHaveBeenCalledWith({
      effectStateIds: [],
      durationUpdates: [],
      reasonCode: 'cadence_progressed'
    });
  });

  it('completes rests, emits recovery contexts, and applies configured recoveries', async () => {
    const { service, recoveryService } = seedCadenceService();

    await service.execute({
      kind: 'start_rest',
      restStateId: 'rest_1',
      restKindId: 'breather',
      characterIds: ['pc_1']
    });

    const result = await service.execute({
      kind: 'complete_rest',
      restStateId: 'rest_1',
      elapsed: {
        unit: 'minute',
        amount: 10
      },
      interrupted: false
    });

    expect(result.derivedContexts).toEqual([
      {
        kind: 'recovery_completed',
        recoveryId: 'breather'
      }
    ]);
    expect(recoveryService.applyRecovery).toHaveBeenCalledWith({
      characterId: 'pc_1',
      recoveryId: 'breather',
      context: {
        elapsed: {
          unit: 'minute',
          amount: 10
        },
        interrupted: false
      },
      reasonCode: 'rest_completed'
    });
  });

  it('rolls back progression writes when the mirrored audit event append fails', async () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const turns = createTurnRepository(db);
    const progression = createProgressionRepository(db);
    const cadenceState = createCadenceStateRepository(db);
    const projector = createCadenceProjector({
      state: cadenceState,
      cadenceDefinitions: {
        counters: [],
        actionSlots: [],
        travelPaces: [{ id: 'steady' }],
        restKinds: [],
        initiative: undefined
      }
    });
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      activePolicyVersion: 1
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });
    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });
    const service = createCadenceService({
      sessionId,
      progression,
      cadenceState,
      projector,
      cadenceDefinitions: {
        counters: [],
        actionSlots: [],
        travelPaces: [{ id: 'steady' }],
        restKinds: [],
        initiative: undefined
      },
      eventLog: {
        append() {
          throw new Error('event log unavailable');
        }
      },
      listCharacterIds: () => ['pc_1'],
      effectService: {
        evaluateEffectExpiry() {
          return {
            expiringEffectIds: [],
            durationUpdates: []
          };
        },
        expireEffects() {
          return {
            expiredEffectIds: [],
            durationUpdates: [],
            reasonCode: 'cadence_progressed'
          };
        }
      },
      recoveryService: {
        applyRecovery() {
          return {
            characterId: 'pc_1',
            recoveryId: 'breather',
            reasonCode: 'rest_completed',
            resourceChanges: [],
            effectChanges: []
          };
        }
      },
      getEventMetadata: () => ({
        turnId: turn.id,
        policyVersionId: 1
      }),
      transaction: <T>(work: () => T) => db.transaction(work)()
    });

    await expect(
      service.execute({
        kind: 'advance_time',
        unit: 'minute',
        amount: 10
      })
    ).rejects.toThrow(/event log unavailable/);
    expect(progression.listBySession(sessionId)).toEqual([]);
  });
```

- [ ] **Step 2: Run the targeted tests to verify they fail**

Run:

```bash
npm test -- tests/cadence/service.test.ts
```

Expected: FAIL because `advance_time`, `start_rest`, `complete_rest`, and the rollback behavior are not implemented yet.

- [ ] **Step 3: Implement time advancement, travel pace, rest lifecycle, and Epic 4 context derivation**

Modify `src/cadence/service.ts`:

```ts
  function deriveContexts(records: Array<{
    scopeType: ProgressionScopeType;
    scopeId: string;
    kind: ProgressionRecord['kind'];
    payload: Record<string, unknown>;
  }>): CadenceDerivedContext[] {
    const contexts: CadenceDerivedContext[] = [];

    for (const record of records) {
      if (record.kind === 'time_advanced') {
        contexts.push({
          kind: 'elapsed_time',
          unit: String(record.payload.unit),
          amount: Number(record.payload.amount)
        });
      }

      if (record.kind === 'round_advanced') {
        contexts.push({
          kind: 'step_advanced',
          counter: String(record.payload.counterKey),
          amount: Number(record.payload.amount)
        });
      }

      if (record.kind === 'rest_completed' && Array.isArray(record.payload.completionRecoveries)) {
        for (const recoveryId of record.payload.completionRecoveries) {
          contexts.push({
            kind: 'recovery_completed',
            recoveryId: String(recoveryId)
          });
        }
      }
    }

    return contexts;
  }

  function parseCharacterIds(value: unknown): string[] {
    if (!Array.isArray(value)) {
      return [];
    }

    return value.filter(
      (entry): entry is string => typeof entry === 'string' && entry.trim().length > 0
    );
  }

  function applyEffectExpiry(
    characterIds: string[],
    context: Extract<CadenceDerivedContext, { kind: 'elapsed_time' | 'step_advanced' }>
  ) {
    for (const characterId of new Set(characterIds)) {
      const evaluation = input.effectService.evaluateEffectExpiry({
        characterId,
        context
      });

      input.effectService.expireEffects({
        effectStateIds: evaluation.expiringEffectIds,
        durationUpdates: evaluation.durationUpdates,
        reasonCode: 'cadence_progressed'
      });
    }
  }

  function applyEpic4SideEffects(records: Array<{
    scopeType: ProgressionScopeType;
    scopeId: string;
    kind: ProgressionRecord['kind'];
    payload: Record<string, unknown>;
  }>) {
    for (const record of records) {
      if (record.kind === 'time_advanced') {
        applyEffectExpiry(input.listCharacterIds(), {
          kind: 'elapsed_time',
          unit: String(record.payload.unit),
          amount: Number(record.payload.amount)
        });
        continue;
      }

      if (record.kind === 'round_advanced') {
        const characterIds = input.cadenceState
          .listEncounterCombatants(record.scopeId)
          .map((combatant) => combatant.characterId)
          .filter((characterId): characterId is string => typeof characterId === 'string');

        applyEffectExpiry(characterIds, {
          kind: 'step_advanced',
          counter: String(record.payload.counterKey),
          amount: Number(record.payload.amount)
        });
        continue;
      }

      if (record.kind !== 'rest_completed') {
        continue;
      }

      const completionRecoveries = Array.isArray(record.payload.completionRecoveries)
        ? record.payload.completionRecoveries.map((value) => String(value))
        : [];
      const characterIds = parseCharacterIds(record.payload.characterIds);

      for (const characterId of new Set(characterIds)) {
        for (const recoveryId of completionRecoveries) {
          input.recoveryService.applyRecovery({
            characterId,
            recoveryId,
            context: {
              elapsed: {
                unit: String(record.payload.elapsedUnit),
                amount: Number(record.payload.elapsedAmount)
              },
              interrupted: Boolean(record.payload.interrupted)
            },
            reasonCode: 'rest_completed'
          });
        }
      }
    }
  }

  function commit(
    records: Array<{
      scopeType: 'session' | 'encounter' | 'combatant' | 'character';
      scopeId: string;
      kind: ProgressionRecord['kind'];
      payload: Record<string, unknown>;
    }>
  ): CadenceMutationResult {
    return input.transaction(() => {
      const metadata = getMetadata();
      const derivedContexts = deriveContexts(records);
      const committed = input.progression.appendBatch({
        sessionId: input.sessionId,
        originTurnId: metadata.turnId,
        originPolicyVersionId: metadata.policyVersionId,
        records
      });

      input.projector.applyRecords(input.sessionId, committed);
      applyEpic4SideEffects(records);
      input.eventLog.append(
        input.sessionId,
        'progression_committed',
        {
          committedRecords: committed.map((record) => ({
            id: record.id,
            kind: record.kind,
            scopeType: record.scopeType,
            scopeId: record.scopeId
          })),
          derivedContexts
        },
        'public',
        metadata
      );

      return {
        ok: true,
        cadence: input.projector.buildSnapshot(input.sessionId),
        committedRecords: committed.map((record) => ({
          id: record.id,
          kind: record.kind,
          scopeType: record.scopeType,
          scopeId: record.scopeId
        })),
        derivedContexts
      };
    });
  }
```

Add these cases inside `execute(command)`:

```ts
        case 'advance_time':
          return commit([
            {
              scopeType: 'session',
              scopeId: input.sessionId,
              kind: 'time_advanced',
              payload: {
                unit: command.unit,
                amount: command.amount
              }
            }
          ]);
        case 'set_travel_pace':
          return commit([
            {
              scopeType: 'session',
              scopeId: input.sessionId,
              kind: 'travel_pace_set',
              payload: {
                travelStateId: command.travelStateId ?? randomUUID(),
                paceId: command.paceId
              }
            }
          ]);
        case 'start_rest':
          return commit([
            {
              scopeType: 'session',
              scopeId: input.sessionId,
              kind: 'rest_started',
              payload: {
                restStateId: command.restStateId ?? randomUUID(),
                restKindId: command.restKindId,
                characterIds: command.characterIds
              }
            }
          ]);
        case 'complete_rest': {
          const activeRest = input.cadenceState.getActiveRestState(input.sessionId);

          if (!activeRest || activeRest.restStateId !== command.restStateId) {
            throw new Error(`Active rest not found: ${command.restStateId}`);
          }

          const restKind = input.cadenceDefinitions.restKinds.find(
            (entry) => entry.id === activeRest.restKindId
          );
          const activeRestMetadata = JSON.parse(activeRest.metadataJson) as {
            characterIds?: unknown;
          };

          return commit([
            {
              scopeType: 'session',
              scopeId: input.sessionId,
              kind: 'rest_completed',
              payload: {
                restStateId: command.restStateId,
                restKindId: activeRest.restKindId,
                elapsedUnit: command.elapsed.unit,
                elapsedAmount: command.elapsed.amount,
                interrupted: command.interrupted,
                characterIds: parseCharacterIds(activeRestMetadata.characterIds),
                completionRecoveries: restKind?.completionRecoveries ?? []
              }
            }
          ]);
        }
        case 'interrupt_rest': {
          const activeRest = input.cadenceState.getActiveRestState(input.sessionId);

          if (!activeRest || activeRest.restStateId !== command.restStateId) {
            throw new Error(`Active rest not found: ${command.restStateId}`);
          }

          return commit([
            {
              scopeType: 'session',
              scopeId: input.sessionId,
              kind: 'rest_interrupted',
              payload: {
                restStateId: command.restStateId,
                restKindId: activeRest.restKindId
              }
            }
          ]);
        }
```

- [ ] **Step 4: Run the targeted test and make sure it passes**

Run:

```bash
npm test -- tests/cadence/service.test.ts
```

Expected: PASS for elapsed-time expiry contexts, rest completion recovery application, and rollback behavior.

- [ ] **Step 5: Commit**

```bash
git add src/cadence/service.ts tests/cadence/service.test.ts
git commit -m "feat: add time and rest progression integration"
```

## Task 6: Wire Cadence Tools, MCP, Context Packet, And Docs

**Files:**
- Modify: `src/engine/tool-registry.ts`
- Modify: `src/engine/persistent-tool-registry.ts`
- Modify: `src/app/bootstrap.ts`
- Modify: `src/mcp/server.ts`
- Modify: `src/memory/context-packet.ts`
- Modify: `src/gm/types.ts`
- Modify: `tests/engine/tool-registry.test.ts`
- Modify: `tests/mcp/server.test.ts`
- Modify: `tests/memory/context-packet.test.ts`
- Modify: `tests/gm/codex-gm.test.ts`
- Modify: `tests/app/live-session.test.ts`
- Modify: `README.md`
- Modify: `docs/current-state.md`
- Modify: `docs/platform-readiness-epics.md`

- [ ] **Step 1: Write the failing registry, MCP, and live-session tests**

Append a cadence routing test to `tests/engine/tool-registry.test.ts`:

```ts
function createCadenceStubs() {
  return {
    getCadenceState: async () => ({
      activeEncounter: null,
      activeTravel: null,
      activeRest: null,
      elapsed: [],
      counters: []
    }),
    executeCadence: async (input: Record<string, unknown>) => ({
      ok: true,
      cadence: {
        activeEncounter: null,
        activeTravel: null,
        activeRest: null,
        elapsed: [],
        counters: []
      },
      committedRecords: [
        {
          id: 'rec_1',
          kind: String(input.kind),
          scopeType: 'session',
          scopeId: 'session_1'
        }
      ],
      derivedContexts: []
    })
  };
}

  it('routes cadence tools to the provided cadence service', async () => {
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
      ...createResourceStubs(),
      ...createResolutionStubs(),
      ...createCadenceStubs()
    });

    await expect(registry.execute('get_cadence_state', {})).resolves.toEqual({
      activeEncounter: null,
      activeTravel: null,
      activeRest: null,
      elapsed: [],
      counters: []
    });
    await expect(
      registry.execute('advance_time', {
        unit: 'minute',
        amount: 10
      })
    ).resolves.toEqual(
      expect.objectContaining({
        ok: true,
        committedRecords: [
          expect.objectContaining({
            kind: 'advance_time'
          })
        ]
      })
    );
  });
```

Append a cadence packet test to `tests/memory/context-packet.test.ts`:

```ts
  it('keeps cadence separate from scene in the context packet', () => {
    const packet = buildContextPacket({
      rules: [],
      scene: {
        locationId: 'camp',
        title: 'At Camp',
        summary: 'Quiet.',
        activeNpcIds: [],
        openThreads: [],
        round: 0
      },
      cadence: {
        activeEncounter: {
          encounterId: 'enc_1',
          activeCombatantId: 'pc_1',
          activeTurnNumber: 1,
          primaryCounter: {
            counterKey: 'round',
            value: 1
          },
          combatants: [],
          activeCombatantSlots: []
        },
        activeTravel: null,
        activeRest: null,
        elapsed: [],
        counters: []
      },
      party: [],
      recap: '',
      dialogue: [],
      enginePolicy: {
        locale: 'en',
        showDcs: false,
        allowHiddenRolls: true
      },
      policySummary: {
        version: 1,
        rollDisposition: 'standard',
        failForward: 'soft',
        informationGenerosity: 'medium',
        retreatSafetyValve: 'soft',
        rewardCadence: 'standard',
        narrationDensity: 'balanced',
        npcWarmth: 'warm',
        kidSafetyLevel: 'cautious'
      }
    });

    expect(packet.scene.locationId).toBe('camp');
    expect(packet.cadence.activeEncounter?.encounterId).toBe('enc_1');
  });
```

Append this live-session test to `tests/app/live-session.test.ts`:

```ts
  it('persists cadence separately from scene and links mirrored progression events to the narrative turn', async () => {
    const dataDir = await createTempDir();
    let characterId = '';

    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (_input, context, helpers) => {
          expect(context.contextPacket.scene.locationId).toBe('camp');
          expect(context.contextPacket.cadence.activeEncounter).toBeNull();

          await helpers.registry.execute('start_combat', {
            encounterId: 'enc_1',
            counterKey: 'round',
            combatants: [
              {
                combatantId: characterId,
                characterId,
                displayName: 'Tamsin Vale',
                sideKey: 'party'
              }
            ],
            initiativeOrder: [
              {
                combatantId: characterId,
                rank: 1,
                score: 14
              }
            ],
            activeCombatantId: characterId
          });
          await helpers.registry.execute('advance_time', {
            unit: 'minute',
            amount: 10
          });
          await helpers.registry.execute('start_rest', {
            restStateId: 'rest_1',
            restKindId: 'breather',
            characterIds: [characterId]
          });

          return 'Cadence updated';
        }
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    characterId = importResult.output.split(': ').at(-1) ?? '';
    expect(characterId).toBeTruthy();

    await expect(session.handleInput('Advance cadence.')).resolves.toEqual({
      output: 'Cadence updated'
    });

    const progressionEvents = session
      .listEvents(100)
      .filter((event) => event.kind === 'progression_committed');

    expect(progressionEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          turnId: expect.any(String),
          policyVersionId: 1
        })
      ])
    );

    const restartedSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (_input, context) => {
          expect(context.contextPacket.scene.locationId).toBe('camp');
          expect(context.contextPacket.cadence).toMatchObject({
            activeEncounter: {
              encounterId: 'enc_1',
              activeTurnNumber: 1
            },
            activeRest: {
              restKindId: 'breather',
              status: 'in_progress'
            }
          });

          return 'Loaded cadence';
        }
      }
    );

    await expect(restartedSession.handleInput('What is active?')).resolves.toEqual({
      output: 'Loaded cadence'
    });
  });
```

- [ ] **Step 2: Run the targeted integration tests to verify they fail**

Run:

```bash
npm test -- tests/engine/tool-registry.test.ts tests/memory/context-packet.test.ts tests/app/live-session.test.ts
```

Expected:

- FAIL because cadence tools are unknown to the registry
- FAIL because `ContextPacket` has no `cadence` field
- FAIL because live-session bootstrap does not build or persist cadence state

- [ ] **Step 3: Wire the cadence service into the registry, MCP server, and runtime context**

Modify `src/engine/tool-registry.ts`:

```ts
import type { CadenceCommand, CadenceMutationResult, CadenceSnapshot } from '../cadence/types.js';

type ToolDeps = {
  // existing deps...
  getCadenceState?: () => Promise<CadenceSnapshot>;
  executeCadence?: (input: CadenceCommand) => Promise<CadenceMutationResult>;
};

        case 'get_cadence_state':
          if (!deps.getCadenceState) {
            throw new Error('Cadence tool not configured: get_cadence_state');
          }

          return deps.getCadenceState();
        case 'start_combat':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: start_combat');
          }

          return deps.executeCadence({
            kind: 'start_combat',
            encounterId: input.encounterId ? String(input.encounterId) : undefined,
            counterKey: String(input.counterKey),
            combatants: Array.isArray(input.combatants)
              ? input.combatants.map((combatant) => ({
                  combatantId: String((combatant as Record<string, unknown>).combatantId),
                  displayName: String((combatant as Record<string, unknown>).displayName),
                  ...(typeof (combatant as Record<string, unknown>).characterId === 'string'
                    ? { characterId: String((combatant as Record<string, unknown>).characterId) }
                    : {}),
                  ...(typeof (combatant as Record<string, unknown>).sideKey === 'string'
                    ? { sideKey: String((combatant as Record<string, unknown>).sideKey) }
                    : {})
                }))
              : [],
            initiativeOrder: Array.isArray(input.initiativeOrder)
              ? input.initiativeOrder.map((entry) => ({
                  combatantId: String((entry as Record<string, unknown>).combatantId),
                  rank: Number((entry as Record<string, unknown>).rank),
                  ...(typeof (entry as Record<string, unknown>).score === 'number'
                    ? { score: Number((entry as Record<string, unknown>).score) }
                    : {}),
                  ...(typeof (entry as Record<string, unknown>).tieBreaker === 'number'
                    ? { tieBreaker: Number((entry as Record<string, unknown>).tieBreaker) }
                    : {})
                }))
              : [],
            activeCombatantId: String(input.activeCombatantId)
          });
        case 'advance_time':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: advance_time');
          }

          return deps.executeCadence({
            kind: 'advance_time',
            unit: String(input.unit),
            amount: Number(input.amount)
          });
        case 'start_rest':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: start_rest');
          }

          return deps.executeCadence({
            kind: 'start_rest',
            restStateId: input.restStateId ? String(input.restStateId) : undefined,
            restKindId: String(input.restKindId),
            characterIds: Array.isArray(input.characterIds)
              ? input.characterIds.map((characterId) => String(characterId))
              : []
          });
```

Add one explicit switch branch per remaining cadence tool, keeping the same
`if (!deps.executeCadence) throw ...` guard used in the examples above:

```ts
        case 'end_combat':
          return deps.executeCadence({
            kind: 'end_combat',
            encounterId: String(input.encounterId)
          });
        case 'add_combatant':
          return deps.executeCadence({
            kind: 'add_combatant',
            encounterId: String(input.encounterId),
            combatantId: String(input.combatantId),
            displayName: String(input.displayName),
            ...(typeof input.characterId === 'string'
              ? { characterId: String(input.characterId) }
              : {}),
            ...(typeof input.sideKey === 'string' ? { sideKey: String(input.sideKey) } : {})
          });
        case 'remove_combatant':
          return deps.executeCadence({
            kind: 'remove_combatant',
            encounterId: String(input.encounterId),
            combatantId: String(input.combatantId)
          });
        case 'set_initiative_order':
          return deps.executeCadence({
            kind: 'set_initiative_order',
            encounterId: String(input.encounterId),
            order: Array.isArray(input.order)
              ? input.order.map((entry) => ({
                  combatantId: String((entry as Record<string, unknown>).combatantId),
                  rank: Number((entry as Record<string, unknown>).rank),
                  ...(typeof (entry as Record<string, unknown>).score === 'number'
                    ? { score: Number((entry as Record<string, unknown>).score) }
                    : {}),
                  ...(typeof (entry as Record<string, unknown>).tieBreaker === 'number'
                    ? { tieBreaker: Number((entry as Record<string, unknown>).tieBreaker) }
                    : {})
                }))
              : []
          });
        case 'advance_round':
          return deps.executeCadence({
            kind: 'advance_round',
            encounterId: String(input.encounterId),
            counterKey: String(input.counterKey),
            amount: Number(input.amount)
          });
        case 'start_combat_turn':
          return deps.executeCadence({
            kind: 'start_combat_turn',
            encounterId: String(input.encounterId),
            combatantId: String(input.combatantId),
            turnNumber: Number(input.turnNumber)
          });
        case 'end_combat_turn':
          return deps.executeCadence({
            kind: 'end_combat_turn',
            encounterId: String(input.encounterId),
            combatantId: String(input.combatantId),
            turnNumber: Number(input.turnNumber)
          });
        case 'consume_action_slot':
          return deps.executeCadence({
            kind: 'consume_action_slot',
            encounterId: String(input.encounterId),
            combatantId: String(input.combatantId),
            slotKey: String(input.slotKey)
          });
        case 'set_travel_pace':
          return deps.executeCadence({
            kind: 'set_travel_pace',
            travelStateId: input.travelStateId ? String(input.travelStateId) : undefined,
            paceId: String(input.paceId)
          });
        case 'complete_rest':
          return deps.executeCadence({
            kind: 'complete_rest',
            restStateId: String(input.restStateId),
            elapsed: {
              unit: String((input.elapsed as Record<string, unknown>).unit),
              amount: Number((input.elapsed as Record<string, unknown>).amount)
            },
            interrupted: Boolean(input.interrupted)
          });
        case 'interrupt_rest':
          return deps.executeCadence({
            kind: 'interrupt_rest',
            restStateId: String(input.restStateId)
          });
```

Modify `src/memory/context-packet.ts`:

```ts
import type { CadenceSnapshot } from '../cadence/types.js';

export type ContextPacket<TParty extends Record<string, unknown> = CharacterSummary> = {
  rules: Array<{ title: string; text: string }>;
  scene: SceneState;
  cadence: CadenceSnapshot;
  party: TParty[];
  recap: string;
  recentDialogue: string[];
  enginePolicy: GmEnginePolicy;
  policySummary: GmPolicySummary;
};

export function buildContextPacket<TParty extends Record<string, unknown>>(input: {
  rules: Array<{ title: string; text: string }>;
  scene: SceneState;
  cadence: CadenceSnapshot;
  party: TParty[];
  recap: string;
  dialogue: string[];
  enginePolicy: GmEnginePolicy;
  policySummary: GmPolicySummary;
}): ContextPacket<TParty> {
  return {
    rules: input.rules.slice(0, 5),
    scene: input.scene,
    cadence: input.cadence,
    party: input.party,
    recap: input.recap,
    recentDialogue: input.dialogue.slice(-4),
    enginePolicy: input.enginePolicy,
    policySummary: input.policySummary
  };
}
```

Modify `src/gm/types.ts` only to pick up the richer `ContextPacket`; no new fields are needed beyond the updated type import.

Modify `src/engine/persistent-tool-registry.ts` and `src/app/bootstrap.ts` to construct cadence state like this:

```ts
import { createCadenceProjector } from '../cadence/projector.js';
import { createCadenceService } from '../cadence/service.js';
import { createProgressionRepository } from '../db/repositories/progression-repository.js';
import { createCadenceStateRepository } from '../db/repositories/cadence-state-repository.js';

  const progression = createProgressionRepository(db);
  const cadenceState = createCadenceStateRepository(db);
  const cadenceDefinitions =
    initialResources.system.cadence?.definitions ?? {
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
    listCharacterIds: () => listScopedCharacterSummaries().map((summary) => summary.id),
    effectService: effectStateService,
    recoveryService,
    getEventMetadata: () => activeRuntimeTurnMetadata ?? undefined,
    transaction
  });

  const registry = createToolRegistry({
    // existing deps...
    getCadenceState: async () => cadenceService.getCadenceState(),
    executeCadence: async (command) => cadenceService.execute(command)
  });

      const context: GmRunContext = {
        // existing fields...
        contextPacket: buildContextPacket({
          rules: buildRulesContext(rules, input, rulesPackId),
          scene: sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE,
          cadence: cadenceService.getCadenceState(),
          party: listScopedCharacterSummaries(),
          recap: session.recap,
          dialogue: listRecentDialogue(eventLog, sessionId, 8),
          enginePolicy: runtimeResources.enginePolicy,
          policySummary: runtimeResources.policySummary
        }),
```

Modify `src/mcp/server.ts` by adding reusable cadence schemas and a helper:

```ts
const cadenceSnapshotSchema = z.object({
  activeEncounter: z
    .object({
      encounterId: z.string().min(1),
      activeCombatantId: z.string().min(1).nullable(),
      activeTurnNumber: z.number().int().min(0),
      round: z.number().int().min(0).nullable(),
      combatants: z.array(
        z.object({
          combatantId: z.string().min(1),
          displayName: z.string().min(1),
          sideKey: z.string().min(1).optional(),
          initiativeRank: z.number().int().optional(),
          initiativeScore: z.number().int().optional(),
          participationStatus: z.string().min(1)
        })
      ),
      activeCombatantSlots: z.array(
        z.object({
          slotKey: z.string().min(1),
          state: z.enum(['open', 'consumed', 'unavailable'])
        })
      )
    })
    .nullable(),
  activeTravel: z.object({
    paceId: z.string().min(1)
  }).nullable(),
  activeRest: z.object({
    restKindId: z.string().min(1),
    status: z.enum(['in_progress', 'completed', 'interrupted'])
  }).nullable(),
  elapsed: z.array(
    z.object({
      scopeType: z.enum(['session', 'encounter', 'combatant', 'character']),
      scopeId: z.string().min(1),
      unit: z.string().min(1),
      totalAmount: z.number().int().min(0)
    })
  ),
  counters: z.array(
    z.object({
      scopeType: z.enum(['session', 'encounter', 'combatant', 'character']),
      scopeId: z.string().min(1),
      counterKey: z.string().min(1),
      value: z.number().int().min(0)
    })
  )
});

const cadenceMutationResultSchema = z.object({
  ok: z.literal(true),
  cadence: cadenceSnapshotSchema,
  committedRecords: z.array(
    z.object({
      id: z.string().min(1),
      kind: z.string().min(1),
      scopeType: z.enum(['session', 'encounter', 'combatant', 'character']),
      scopeId: z.string().min(1)
    })
  ),
  derivedContexts: z.array(z.record(z.string(), z.unknown()))
});

function registerCadenceTool<TInput extends z.ZodRawShape>(
  server: McpServer,
  registry: ReturnType<typeof createPersistentToolRegistry>,
  inputSchema: TInput,
  name: string,
  description: string,
  buildInput: (input: z.infer<z.ZodObject<TInput>>) => Record<string, unknown>
) {
  server.registerTool(
    name,
    {
      description,
      inputSchema,
      outputSchema: cadenceMutationResultSchema.shape
    },
    async (input) =>
      buildReply(
        (await registry.execute(name, buildInput(input as z.infer<z.ZodObject<TInput>>))) as z.infer<
          typeof cadenceMutationResultSchema
        >
      )
  );
}
```

Register the cadence tools explicitly:

```ts
server.registerTool(
  'get_cadence_state',
  {
    description: 'Return the projected cadence state for the active session.',
    inputSchema: {},
    outputSchema: cadenceSnapshotSchema.shape
  },
  async () =>
    buildReply((await registry.execute('get_cadence_state', {})) as z.infer<typeof cadenceSnapshotSchema>)
);

registerCadenceTool(
  server,
  registry,
  {
    encounterId: z.string().min(1).optional(),
    counterKey: z.string().min(1),
    combatants: z.array(
      z.object({
        combatantId: z.string().min(1),
        displayName: z.string().min(1),
        characterId: z.string().min(1).optional(),
        sideKey: z.string().min(1).optional()
      })
    ),
    initiativeOrder: z.array(
      z.object({
        combatantId: z.string().min(1),
        rank: z.number().int().min(1),
        score: z.number().int().optional(),
        tieBreaker: z.number().int().optional()
      })
    ),
    activeCombatantId: z.string().min(1)
  },
  'start_combat',
  'Start a combat encounter and project the initial initiative and slot state.',
  (input) => ({ kind: 'start_combat', ...input })
);

registerCadenceTool(
  server,
  registry,
  {
    encounterId: z.string().min(1)
  },
  'end_combat',
  'End an active combat encounter.',
  (input) => ({ kind: 'end_combat', ...input })
);

registerCadenceTool(
  server,
  registry,
  {
    encounterId: z.string().min(1),
    combatantId: z.string().min(1),
    displayName: z.string().min(1),
    characterId: z.string().min(1).optional(),
    sideKey: z.string().min(1).optional()
  },
  'add_combatant',
  'Add a combatant to an active encounter.',
  (input) => ({ kind: 'add_combatant', ...input })
);

registerCadenceTool(
  server,
  registry,
  {
    encounterId: z.string().min(1),
    combatantId: z.string().min(1)
  },
  'remove_combatant',
  'Remove a combatant from an active encounter.',
  (input) => ({ kind: 'remove_combatant', ...input })
);

registerCadenceTool(
  server,
  registry,
  {
    encounterId: z.string().min(1),
    order: z.array(
      z.object({
        combatantId: z.string().min(1),
        rank: z.number().int().min(1),
        score: z.number().int().optional(),
        tieBreaker: z.number().int().optional()
      })
    )
  },
  'set_initiative_order',
  'Replace the active initiative ordering for an encounter.',
  (input) => ({ kind: 'set_initiative_order', ...input })
);

registerCadenceTool(
  server,
  registry,
  {
    encounterId: z.string().min(1),
    counterKey: z.string().min(1),
    amount: z.number().int().positive()
  },
  'advance_round',
  'Advance the encounter counter used for combat rounds or similar cadence.',
  (input) => ({ kind: 'advance_round', ...input })
);

registerCadenceTool(
  server,
  registry,
  {
    encounterId: z.string().min(1),
    combatantId: z.string().min(1),
    turnNumber: z.number().int().min(1)
  },
  'start_combat_turn',
  'Start a combat turn for the specified combatant.',
  (input) => ({ kind: 'start_combat_turn', ...input })
);

registerCadenceTool(
  server,
  registry,
  {
    encounterId: z.string().min(1),
    combatantId: z.string().min(1),
    turnNumber: z.number().int().min(1)
  },
  'end_combat_turn',
  'End a combat turn for the specified combatant.',
  (input) => ({ kind: 'end_combat_turn', ...input })
);

registerCadenceTool(
  server,
  registry,
  {
    encounterId: z.string().min(1),
    combatantId: z.string().min(1),
    slotKey: z.string().min(1)
  },
  'consume_action_slot',
  'Consume an open action slot for a combatant.',
  (input) => ({ kind: 'consume_action_slot', ...input })
);

registerCadenceTool(
  server,
  registry,
  {
    unit: z.string().min(1),
    amount: z.number().int().positive()
  },
  'advance_time',
  'Advance elapsed time for the active session.',
  (input) => ({ kind: 'advance_time', ...input })
);

registerCadenceTool(
  server,
  registry,
  {
    travelStateId: z.string().min(1).optional(),
    paceId: z.string().min(1)
  },
  'set_travel_pace',
  'Set or replace the active travel pace projection.',
  (input) => ({ kind: 'set_travel_pace', ...input })
);

registerCadenceTool(
  server,
  registry,
  {
    restStateId: z.string().min(1).optional(),
    restKindId: z.string().min(1),
    characterIds: z.array(z.string().min(1)).min(1)
  },
  'start_rest',
  'Start a rest window for one or more characters.',
  (input) => ({ kind: 'start_rest', ...input })
);

registerCadenceTool(
  server,
  registry,
  {
    restStateId: z.string().min(1),
    elapsed: z.object({
      unit: z.string().min(1),
      amount: z.number().int().positive()
    }),
    interrupted: z.boolean()
  },
  'complete_rest',
  'Complete the active rest window and apply configured recoveries.',
  (input) => ({ kind: 'complete_rest', ...input })
);

registerCadenceTool(
  server,
  registry,
  {
    restStateId: z.string().min(1)
  },
  'interrupt_rest',
  'Interrupt the active rest window without applying recoveries.',
  (input) => ({ kind: 'interrupt_rest', ...input })
);
```

- [ ] **Step 4: Update the docs to reflect Epic 5**

Modify `README.md` V1 features list by adding:

```md
- dedicated progression-ledger-driven cadence for combat, time, travel, and rest hooks
```

Modify `docs/current-state.md` summary section by adding:

```md
- drive combat and cadence through a dedicated progression ledger plus projected cadence state
- expose cadence state separately from scene framing in the GM runtime
```

Modify `docs/platform-readiness-epics.md` by changing the Epic 5 section header to:

```md
## Epic 5: Combat, Initiative, And Time Model

Status: done
```

And append:

```md
Implemented in the platform as:

- a dedicated progression ledger
- projected cadence read models
- deterministic cadence tools
- Epic 4 progression-context integration
```

- [ ] **Step 5: Run targeted integration tests, then full verification**

Run:

```bash
npm test -- tests/engine/tool-registry.test.ts tests/mcp/server.test.ts tests/memory/context-packet.test.ts tests/gm/codex-gm.test.ts tests/app/live-session.test.ts
npm run check
npm test
```

Expected:

- targeted tests PASS for cadence routing, MCP schemas, context packets, and live-session persistence
- `npm run check` PASS
- full `npm test` PASS

- [ ] **Step 6: Commit**

```bash
git add src/engine/tool-registry.ts src/engine/persistent-tool-registry.ts src/app/bootstrap.ts src/mcp/server.ts src/memory/context-packet.ts src/gm/types.ts tests/engine/tool-registry.test.ts tests/mcp/server.test.ts tests/memory/context-packet.test.ts tests/gm/codex-gm.test.ts tests/app/live-session.test.ts README.md docs/current-state.md docs/platform-readiness-epics.md
git commit -m "feat: wire cadence tools and runtime context"
```
