# Narrative State Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Epic 7 by adding typed narrative refs, durable relationship/consequence/thread state, bounded narrative context promotion, and visibility-aware audit/explain support without hardcoding D&D semantics into the core runtime.

**Architecture:** Keep SQLite authoritative for current narrative state and the event log authoritative for the audit trail. Add a narrow `narrative-state` service layer plus a campaign-local ref catalog, project only bounded promoted narrative context into the GM packet, and keep resolution/cadence decoupled by using explicit narrative influence audit records instead of making the core resolution engine read narrative tables directly.

**Tech Stack:** TypeScript, Node.js 22, SQLite via `better-sqlite3`, `yaml`, `zod`, `vitest`, existing bootstrap / MCP / audit plumbing

---

## Scope Check

This plan implements the approved Epic 7 platform slice:

- typed `NarrativeRef` support for `character`, `npc`, `location`, and `campaign`
- optional module-declared role-aware narrative kind definitions
- dedicated persistence for registered refs, relationship state, consequences, and threads
- semantic deterministic mutation/query tools
- explicit promotion into bounded GM runtime context
- mirrored audit events with visibility and turn metadata
- `/explain-turn` linkage for narrative influence on later rulings

This plan intentionally does not implement:

- a generic graph engine
- automatic narrative expiry
- D&D-specific rules semantics in core code
- automatic migration of `scene.openThreads` into durable threads
- direct narrative-state reads inside `src/resolution/`

One internal audit helper, `record_narrative_influence`, is included in the implementation even though it is not part of the public narrative-state mutation surface. It exists only to populate the approved `narrative_influence` explanation shape.

## File Map

### Task 1: Module Narrative Definitions

- Create: `src/narrative-state/types.ts`
- Create: `src/narrative-state/definition-loader.ts`
- Modify: `src/modules/types.ts`
- Modify: `src/modules/validation.ts`
- Modify: `systems/example-fantasy/0.2.0/module.yaml`
- Create: `systems/example-fantasy/0.2.0/narrative/definitions.yaml`
- Create: `tests/narrative-state/definition-loader.test.ts`
- Modify: `tests/modules/module-loader.test.ts`
- Modify: `tests/modules/module-check.test.ts`

### Task 2: Narrative Persistence

- Create: `src/db/migrations/0011_narrative_state.sql`
- Create: `src/db/repositories/narrative-ref-repository.ts`
- Create: `src/db/repositories/relationship-state-repository.ts`
- Create: `src/db/repositories/narrative-consequence-repository.ts`
- Create: `src/db/repositories/narrative-thread-repository.ts`
- Create: `tests/db/narrative-state-repositories.test.ts`
- Modify: `tests/db/game-db.test.ts`

### Task 3: Ref Resolution And Narrative Services

- Create: `src/narrative-state/ref-resolver.ts`
- Create: `src/narrative-state/service.ts`
- Create: `tests/narrative-state/ref-resolver.test.ts`
- Create: `tests/narrative-state/service.test.ts`

### Task 4: Narrative Context Projection

- Create: `src/narrative-state/context-service.ts`
- Modify: `src/memory/context-packet.ts`
- Modify: `src/app/bootstrap.ts`
- Create: `tests/narrative-state/context-service.test.ts`
- Modify: `tests/memory/context-packet.test.ts`
- Modify: `tests/gm/codex-gm.test.ts`
- Modify: `tests/app/live-session.test.ts`

### Task 5: Tool Surface, Audit Mirroring, And Explain Linkage

- Create: `src/db/migrations/0012_turn_explanation_state_ids.sql`
- Create: `src/engine/narrative-tool-adapter.ts`
- Modify: `src/audit/types.ts`
- Modify: `src/audit/turn-audit.ts`
- Modify: `src/audit/explain-turn.ts`
- Modify: `src/db/repositories/explanation-repository.ts`
- Modify: `src/engine/tool-registry.ts`
- Modify: `src/engine/persistent-tool-registry.ts`
- Modify: `src/app/bootstrap.ts`
- Modify: `src/mcp/server.ts`
- Create: `tests/engine/narrative-tool-adapter.test.ts`
- Modify: `tests/engine/tool-registry.test.ts`
- Modify: `tests/engine/persistent-tool-registry.test.ts`
- Modify: `tests/mcp/server.test.ts`
- Modify: `tests/audit/turn-audit.test.ts`
- Modify: `tests/app/live-session.test.ts`
- Modify: `tests/db/game-db.test.ts`

### Task 6: Docs And Verification

- Modify: `README.md`
- Modify: `docs/current-state.md`
- Modify: `docs/architecture/overview.md`
- Modify: `docs/platform-readiness-epics.md`

## Task 1: Add Optional Module Narrative Definitions

**Files:**
- Create: `src/narrative-state/types.ts`
- Create: `src/narrative-state/definition-loader.ts`
- Modify: `src/modules/types.ts`
- Modify: `src/modules/validation.ts`
- Modify: `systems/example-fantasy/0.2.0/module.yaml`
- Create: `systems/example-fantasy/0.2.0/narrative/definitions.yaml`
- Create: `tests/narrative-state/definition-loader.test.ts`
- Modify: `tests/modules/module-loader.test.ts`
- Modify: `tests/modules/module-check.test.ts`

- [ ] **Step 1: Write the failing tests and the smoke-pack narrative definition fixture**

Create `tests/narrative-state/definition-loader.test.ts`:

```ts
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadNarrativeDefinitions } from '../../src/narrative-state/definition-loader.js';

describe('loadNarrativeDefinitions', () => {
  it('parses role-aware relationship, consequence, and thread definitions', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'narrative-defs-'));
    const filePath = path.join(root, 'definitions.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      filePath,
      [
        'relationshipKinds:',
        '  - id: trust',
        '    sourceKinds: [character, npc]',
        '    targetKinds: [character, npc]',
        '    directional: true',
        '    valueMode: integer',
        '    defaultVisibility: public',
        '    allowVisibilityOverride: false',
        'consequenceKinds:',
        '  - id: favor_owed',
        '    subjectKinds: [character, campaign]',
        '    targetKinds: [npc, campaign]',
        '    scopes: [campaign]',
        '    detailSchema: favor_owed',
        '    defaultVisibility: owner_audit',
        '    allowedVisibilityOverrides: [gm_hidden, reveal_later]',
        'threadKinds:',
        '  - id: unresolved_debt',
        '    subjectKinds: [character, campaign]',
        '    targetKinds: [npc, location, campaign]',
        '    defaultVisibility: public',
        '    allowVisibilityOverride: true'
      ].join('\\n'),
      'utf8'
    );

    expect(loadNarrativeDefinitions(filePath)).toEqual({
      relationshipKinds: [
        expect.objectContaining({
          id: 'trust',
          sourceKinds: ['character', 'npc'],
          targetKinds: ['character', 'npc'],
          directional: true,
          valueMode: 'integer',
          defaultVisibility: 'public',
          allowVisibilityOverride: false
        })
      ],
      consequenceKinds: [
        expect.objectContaining({
          id: 'favor_owed',
          subjectKinds: ['character', 'campaign'],
          targetKinds: ['npc', 'campaign'],
          scopes: ['campaign'],
          detailSchema: 'favor_owed',
          defaultVisibility: 'owner_audit',
          allowedVisibilityOverrides: ['gm_hidden', 'reveal_later']
        })
      ],
      threadKinds: [
        expect.objectContaining({
          id: 'unresolved_debt',
          targetKinds: ['npc', 'location', 'campaign']
        })
      ]
    });
  });
});
```

Add the smoke-pack fixture at `systems/example-fantasy/0.2.0/narrative/definitions.yaml`:

```yaml
relationshipKinds:
  - id: trust
    sourceKinds: [character, npc]
    targetKinds: [character, npc]
    directional: true
    valueMode: integer
    defaultVisibility: public
    allowVisibilityOverride: false
consequenceKinds:
  - id: favor_owed
    subjectKinds: [character, campaign]
    targetKinds: [npc, campaign]
    scopes: [campaign]
    detailSchema: favor_owed
    defaultVisibility: owner_audit
    allowedVisibilityOverrides: [gm_hidden, reveal_later]
threadKinds:
  - id: unresolved_debt
    subjectKinds: [character, campaign]
    targetKinds: [npc, location, campaign]
    defaultVisibility: public
    allowVisibilityOverride: true
```

Modify `systems/example-fantasy/0.2.0/module.yaml` to include:

```yaml
narrative:
  definitions: narrative/definitions.yaml
```

Update `tests/modules/module-loader.test.ts`:

```ts
  it('loads optional narrative kind definitions from the module', () => {
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );

    expect(system.narrative?.definitions.relationshipKinds).toEqual([
      expect.objectContaining({ id: 'trust' })
    ]);
    expect(system.narrative?.definitions.consequenceKinds).toEqual([
      expect.objectContaining({ id: 'favor_owed' })
    ]);
    expect(system.narrative?.definitions.threadKinds).toEqual([
      expect.objectContaining({ id: 'unresolved_debt' })
    ]);
  });
```

Update `tests/modules/module-check.test.ts` with:

```ts
    expect(result.output).toContain('reference-adventure@0.1.0');
    expect(result.output).toContain('example-fantasy@0.2.0');
```

- [ ] **Step 2: Run the targeted loader and module tests to verify failure**

Run:

```bash
./node_modules/.bin/vitest run tests/narrative-state/definition-loader.test.ts tests/modules/module-loader.test.ts tests/modules/module-check.test.ts
```

Expected: FAIL because `src/narrative-state/definition-loader.ts` does not exist and the module contract does not yet accept `narrative.definitions`.

- [ ] **Step 3: Implement the narrative definition schema, loader, and optional module seam**

Create `src/narrative-state/types.ts`:

```ts
import { z } from 'zod';
import { visibilitySchema } from '../audit/types.js';

export const narrativeRefKindSchema = z.enum([
  'character',
  'npc',
  'location',
  'campaign'
]);

const allowVisibilityOverrideSchema = z
  .object({
    allowVisibilityOverride: z.boolean()
  })
  .strict();

const allowedVisibilityOverridesSchema = z
  .object({
    allowedVisibilityOverrides: z.array(visibilitySchema).min(1)
  })
  .strict();

const noVisibilityOverrideSchema = z.object({}).strict();

const visibilityOverridePolicySchema = z
  .union([
    allowVisibilityOverrideSchema,
    allowedVisibilityOverridesSchema,
    noVisibilityOverrideSchema
  ])
  .superRefine((value, ctx) => {
    if (
      'allowVisibilityOverride' in value &&
      'allowedVisibilityOverrides' in value
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Only one visibility override mechanism may be declared'
      });
    }
  });

const relationshipKindSchema = z
  .object({
    id: z.string().min(1),
    sourceKinds: z.array(narrativeRefKindSchema).min(1),
    targetKinds: z.array(narrativeRefKindSchema).min(1),
    directional: z.boolean(),
    valueMode: z.enum(['none', 'integer', 'rank']).default('none'),
    defaultVisibility: visibilitySchema
  })
  .and(visibilityOverridePolicySchema);

const consequenceKindSchema = z
  .object({
    id: z.string().min(1),
    subjectKinds: z.array(narrativeRefKindSchema).min(1),
    targetKinds: z.array(narrativeRefKindSchema).min(1),
    scopes: z.array(z.enum(['scene', 'session', 'campaign'])).min(1),
    detailSchema: z.string().min(1),
    defaultVisibility: visibilitySchema
  })
  .and(visibilityOverridePolicySchema);

const threadKindSchema = z
  .object({
    id: z.string().min(1),
    subjectKinds: z.array(narrativeRefKindSchema).min(1),
    targetKinds: z.array(narrativeRefKindSchema).min(1),
    defaultVisibility: visibilitySchema
  })
  .and(visibilityOverridePolicySchema);

export const narrativeDefinitionsDocumentSchema = z
  .object({
    relationshipKinds: z.array(relationshipKindSchema).default([]),
    consequenceKinds: z.array(consequenceKindSchema).default([]),
    threadKinds: z.array(threadKindSchema).default([])
  })
  .strict();

export type NarrativeDefinitionsDocument = z.infer<
  typeof narrativeDefinitionsDocumentSchema
>;
```

Create `src/narrative-state/definition-loader.ts`:

```ts
import fs from 'node:fs';
import YAML from 'yaml';
import {
  narrativeDefinitionsDocumentSchema,
  type NarrativeDefinitionsDocument
} from './types.js';

export function loadNarrativeDefinitions(filePath: string): NarrativeDefinitionsDocument {
  const parsed = YAML.parse(fs.readFileSync(filePath, 'utf8'));
  return narrativeDefinitionsDocumentSchema.parse(parsed);
}
```

Update `src/modules/types.ts`:

```ts
import type { NarrativeDefinitionsDocument } from '../narrative-state/types.js';

const narrativeContractSchema = z
  .object({
    definitions: z.string().min(1)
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
    schema: z.object({
      character: z.string().min(1),
      resources: z.string().min(1),
      effects: z.string().min(1)
    }).strict(),
    character: characterContractSchema,
    resolution: resolutionContractSchema.optional(),
    cadence: cadenceContractSchema.optional(),
    narrative: narrativeContractSchema.optional(),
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
  'character' | 'resolution' | 'cadence' | 'narrative' | 'rules'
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
  narrative?: {
    definitionsPath: string;
    definitions: NarrativeDefinitionsDocument;
  };
  rules: ModuleRule[];
};
```

Update `src/modules/validation.ts` by adding narrative imports, the narrative-definition load branch beside the existing `resolution` and `cadence` branches, and `narrative: narrative ?? undefined` in the returned `LoadedSystemModule`:

```ts
import { loadNarrativeDefinitions } from '../narrative-state/definition-loader.js';
import type { NarrativeDefinitionsDocument } from '../narrative-state/types.js';

// After cadence loading:
const narrativeDefinitions = manifest.narrative
  ? resolveReadableModulePath(
      identity,
      manifest.narrative.definitions,
      'file',
      'narrative.definitions',
      diagnostics
    )
  : null;

const narrative =
  narrativeDefinitions && manifest.narrative
    ? (() => {
        try {
          return {
            definitionsPath: narrativeDefinitions,
            definitions: loadNarrativeDefinitions(narrativeDefinitions)
          };
        } catch (error) {
          addDiagnostic(diagnostics, {
            code: 'module_narrative_invalid',
            message: `Invalid narrative definitions at ${narrativeDefinitions}: ${toMessage(error)}`,
            rootDir: identity.rootDir,
            moduleId: identity.moduleId,
            moduleVersion: identity.moduleVersion,
            file: manifest.narrative.definitions
          });
          return null;
        }
      })()
    : null;

// In the final returned module object:
return {
  ...manifest,
  rootDir,
  promptsRoot: promptsRootPath,
  character: {
    schemaPath: characterSchemaPath,
    creationPath: characterCreationPath,
    mappings: manifest.character.mappings
  },
  resources: resourcesDocument,
  effects: effectsDocument,
  resolution: resolution ?? undefined,
  cadence: cadence ?? undefined,
  narrative: narrative ?? undefined,
  rules: loadedRules.map((entry) => entry.rule)
};
```

- [ ] **Step 4: Run the targeted tests to verify the narrative definition seam passes**

Run:

```bash
./node_modules/.bin/vitest run tests/narrative-state/definition-loader.test.ts tests/modules/module-loader.test.ts tests/modules/module-check.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit the module narrative seam**

Run:

```bash
git add src/narrative-state/types.ts src/narrative-state/definition-loader.ts src/modules/types.ts src/modules/validation.ts systems/example-fantasy/0.2.0/module.yaml systems/example-fantasy/0.2.0/narrative/definitions.yaml tests/narrative-state/definition-loader.test.ts tests/modules/module-loader.test.ts tests/modules/module-check.test.ts
git commit -m "feat: add module narrative definitions"
```

## Task 2: Add Narrative-State Persistence And Repositories

**Files:**
- Create: `src/db/migrations/0011_narrative_state.sql`
- Create: `src/db/repositories/narrative-ref-repository.ts`
- Create: `src/db/repositories/relationship-state-repository.ts`
- Create: `src/db/repositories/narrative-consequence-repository.ts`
- Create: `src/db/repositories/narrative-thread-repository.ts`
- Create: `tests/db/narrative-state-repositories.test.ts`
- Modify: `tests/db/game-db.test.ts`

- [ ] **Step 1: Write the failing repository and migration tests**

Create `tests/db/narrative-state-repositories.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createNarrativeRefRepository } from '../../src/db/repositories/narrative-ref-repository.js';
import { createRelationshipStateRepository } from '../../src/db/repositories/relationship-state-repository.js';
import { createNarrativeConsequenceRepository } from '../../src/db/repositories/narrative-consequence-repository.js';
import { createNarrativeThreadRepository } from '../../src/db/repositories/narrative-thread-repository.js';

describe('narrative-state repositories', () => {
  it('round-trips refs and current state rows', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const refs = createNarrativeRefRepository(db);
    const relationships = createRelationshipStateRepository(db);
    const consequences = createNarrativeConsequenceRepository(db);
    const threads = createNarrativeThreadRepository(db);

    refs.register({
      campaignId: 'campaign-1',
      refKind: 'npc',
      refId: 'ferryman',
      displayName: 'Old Ferryman',
      status: 'active',
      metadataJson: '{}'
    });

    relationships.upsert({
      id: 'rel-1',
      campaignId: 'campaign-1',
      kind: 'trust',
      sourceRefKind: 'character',
      sourceRefId: 'pc-1',
      targetRefKind: 'npc',
      targetRefId: 'ferryman',
      summary: 'The ferryman trusts the scout.',
      visibility: 'public',
      promotion: 'gm_context',
      status: 'active',
      strengthValue: 2,
      rankKey: null
    });

    consequences.create({
      id: 'con-1',
      campaignId: 'campaign-1',
      kind: 'favor_owed',
      subjectRefKind: 'character',
      subjectRefId: 'pc-1',
      targetRefKind: 'npc',
      targetRefId: 'ferryman',
      scope: 'campaign',
      summary: 'A favor is owed.',
      detailJson: JSON.stringify({ state: 'open' }),
      visibility: 'owner_audit',
      promotion: 'mechanical_candidate',
      status: 'active'
    });

    threads.create({
      id: 'thr-1',
      campaignId: 'campaign-1',
      kind: 'unresolved_debt',
      title: 'Debt at the river crossing',
      subjectRefKind: 'character',
      subjectRefId: 'pc-1',
      targetRefKind: 'npc',
      targetRefId: 'ferryman',
      summary: 'The crossing debt is still unresolved.',
      visibility: 'public',
      promotion: 'none',
      status: 'open'
    });

    expect(refs.get('campaign-1', 'npc', 'ferryman')).toMatchObject({
      displayName: 'Old Ferryman'
    });
    expect(relationships.listByCampaign('campaign-1')).toEqual([
      expect.objectContaining({ id: 'rel-1', strengthValue: 2 })
    ]);
    expect(consequences.listByCampaign('campaign-1')).toEqual([
      expect.objectContaining({ id: 'con-1', scope: 'campaign' })
    ]);
    expect(threads.listByCampaign('campaign-1')).toEqual([
      expect.objectContaining({ id: 'thr-1', status: 'open' })
    ]);
  });
});
```

Update `tests/db/game-db.test.ts` with:

```ts
    expect(tableNames).toEqual(
      expect.arrayContaining([
        'campaign_narrative_refs',
        'relationship_states',
        'narrative_consequences',
        'narrative_threads'
      ])
    );
```

- [ ] **Step 2: Run the targeted DB tests to verify failure**

Run:

```bash
./node_modules/.bin/vitest run tests/db/narrative-state-repositories.test.ts tests/db/game-db.test.ts
```

Expected: FAIL because the migration and repositories do not exist.

- [ ] **Step 3: Implement the migration and repository layer**

Create `src/db/migrations/0011_narrative_state.sql`:

```sql
CREATE TABLE IF NOT EXISTS campaign_narrative_refs (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  ref_kind TEXT NOT NULL CHECK (ref_kind IN ('npc', 'location')),
  ref_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'retired')),
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (campaign_id, ref_kind, ref_id)
);

CREATE TABLE IF NOT EXISTS relationship_states (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  source_ref_kind TEXT NOT NULL,
  source_ref_id TEXT NOT NULL,
  target_ref_kind TEXT NOT NULL,
  target_ref_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')),
  promotion TEXT NOT NULL CHECK (promotion IN ('none', 'gm_context', 'mechanical_candidate')),
  status TEXT NOT NULL CHECK (status IN ('active', 'retired', 'superseded')),
  strength_value INTEGER,
  rank_key TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (campaign_id, kind, source_ref_kind, source_ref_id, target_ref_kind, target_ref_id)
);

CREATE TABLE IF NOT EXISTS narrative_consequences (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  subject_ref_kind TEXT,
  subject_ref_id TEXT,
  target_ref_kind TEXT,
  target_ref_id TEXT,
  scope TEXT NOT NULL CHECK (scope IN ('scene', 'session', 'campaign')),
  summary TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')),
  promotion TEXT NOT NULL CHECK (promotion IN ('none', 'gm_context', 'mechanical_candidate')),
  status TEXT NOT NULL CHECK (status IN ('active', 'resolved', 'superseded', 'retired')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS narrative_threads (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  subject_ref_kind TEXT,
  subject_ref_id TEXT,
  target_ref_kind TEXT,
  target_ref_id TEXT,
  summary TEXT NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'gm_hidden', 'owner_audit', 'reveal_later')),
  promotion TEXT NOT NULL CHECK (promotion IN ('none', 'gm_context', 'mechanical_candidate')),
  status TEXT NOT NULL CHECK (status IN ('open', 'advanced', 'resolved', 'closed', 'superseded')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

Create `src/db/repositories/narrative-ref-repository.ts`:

```ts
import type { GameDb } from '../database.js';

export function createNarrativeRefRepository(db: GameDb) {
  return {
    register(input: {
      campaignId: string;
      refKind: 'npc' | 'location';
      refId: string;
      displayName: string;
      status: 'active' | 'retired';
      metadataJson: string;
    }) {
      db.prepare(
        `INSERT INTO campaign_narrative_refs (
           campaign_id,
           ref_kind,
           ref_id,
           display_name,
           status,
           metadata_json
         ) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(campaign_id, ref_kind, ref_id) DO UPDATE SET
           display_name = excluded.display_name,
           status = excluded.status,
           metadata_json = excluded.metadata_json,
           updated_at = CURRENT_TIMESTAMP`
      ).run(
        input.campaignId,
        input.refKind,
        input.refId,
        input.displayName,
        input.status,
        input.metadataJson
      );
    },
    get(campaignId: string, refKind: 'npc' | 'location', refId: string) {
      return db.prepare(
        `SELECT
           campaign_id AS campaignId,
           ref_kind AS refKind,
           ref_id AS refId,
           display_name AS displayName,
           status,
           metadata_json AS metadataJson
         FROM campaign_narrative_refs
         WHERE campaign_id = ? AND ref_kind = ? AND ref_id = ?`
      ).get(campaignId, refKind, refId) ?? null;
    },
    listByCampaign(campaignId: string) {
      return db.prepare(
        `SELECT
           campaign_id AS campaignId,
           ref_kind AS refKind,
           ref_id AS refId,
           display_name AS displayName,
           status,
           metadata_json AS metadataJson
         FROM campaign_narrative_refs
         WHERE campaign_id = ?
         ORDER BY ref_kind, ref_id`
      ).all(campaignId);
    }
  };
}
```

Create `src/db/repositories/relationship-state-repository.ts`, `src/db/repositories/narrative-consequence-repository.ts`, and `src/db/repositories/narrative-thread-repository.ts` with these exact responsibilities:

```ts
// src/db/repositories/relationship-state-repository.ts
export type RelationshipStateRow = {
  id: string;
  campaignId: string;
  kind: string;
  sourceRefKind: string;
  sourceRefId: string;
  targetRefKind: string;
  targetRefId: string;
  summary: string;
  visibility: 'public' | 'gm_hidden' | 'owner_audit' | 'reveal_later';
  promotion: 'none' | 'gm_context' | 'mechanical_candidate';
  status: 'active' | 'retired' | 'superseded';
  strengthValue: number | null;
  rankKey: string | null;
};

// required methods:
// - upsert(input): insert/update by natural edge key
// - get(id): fetch one row by primary key
// - listByCampaign(campaignId): ordered by updated_at desc, id desc
// - updatePromotion(id, promotion): set promotion and updated_at
// - updateStatus(id, status): set status and updated_at

// src/db/repositories/narrative-consequence-repository.ts
export type NarrativeConsequenceRow = {
  id: string;
  campaignId: string;
  kind: string;
  subjectRefKind: string | null;
  subjectRefId: string | null;
  targetRefKind: string | null;
  targetRefId: string | null;
  scope: 'scene' | 'session' | 'campaign';
  summary: string;
  detailJson: string;
  visibility: 'public' | 'gm_hidden' | 'owner_audit' | 'reveal_later';
  promotion: 'none' | 'gm_context' | 'mechanical_candidate';
  status: 'active' | 'resolved' | 'superseded' | 'retired';
};

// required methods:
// - create(input): insert one row
// - get(id): fetch one row by primary key
// - listByCampaign(campaignId): ordered by updated_at desc, id desc
// - updatePromotion(id, promotion): set promotion and updated_at
// - updateStatus(id, status): set status and updated_at

// src/db/repositories/narrative-thread-repository.ts
export type NarrativeThreadRow = {
  id: string;
  campaignId: string;
  kind: string;
  title: string;
  subjectRefKind: string | null;
  subjectRefId: string | null;
  targetRefKind: string | null;
  targetRefId: string | null;
  summary: string;
  visibility: 'public' | 'gm_hidden' | 'owner_audit' | 'reveal_later';
  promotion: 'none' | 'gm_context' | 'mechanical_candidate';
  status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded';
};

// required methods:
// - create(input): insert one row
// - get(id): fetch one row by primary key
// - listByCampaign(campaignId): ordered by updated_at desc, id desc
// - update(input): change title/summary/status and updated_at
// - updatePromotion(id, promotion): set promotion and updated_at
// - updateStatus(id, status): set status and updated_at
```

- [ ] **Step 4: Run the targeted DB tests to verify persistence passes**

Run:

```bash
./node_modules/.bin/vitest run tests/db/narrative-state-repositories.test.ts tests/db/game-db.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit the persistence layer**

Run:

```bash
git add src/db/migrations/0011_narrative_state.sql src/db/repositories/narrative-ref-repository.ts src/db/repositories/relationship-state-repository.ts src/db/repositories/narrative-consequence-repository.ts src/db/repositories/narrative-thread-repository.ts tests/db/narrative-state-repositories.test.ts tests/db/game-db.test.ts
git commit -m "feat: persist narrative state"
```

## Task 3: Implement Ref Resolution And The Narrative-State Service

**Files:**
- Create: `src/narrative-state/ref-resolver.ts`
- Create: `src/narrative-state/service.ts`
- Create: `tests/narrative-state/ref-resolver.test.ts`
- Create: `tests/narrative-state/service.test.ts`

- [ ] **Step 1: Write the failing resolver and service tests**

Create `tests/narrative-state/ref-resolver.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createNarrativeRefResolver } from '../../src/narrative-state/ref-resolver.js';

describe('createNarrativeRefResolver', () => {
  it('resolves character, campaign, npc, and location refs for one campaign', () => {
    const resolver = createNarrativeRefResolver({
      campaignId: 'campaign-1',
      campaigns: { get: vi.fn(() => ({ id: 'campaign-1' })) },
      characters: { get: vi.fn((id: string) => (id === 'pc-1' ? { id, campaignId: 'campaign-1', systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' } : null)) },
      narrativeRefs: {
        get: vi.fn((campaignId: string, kind: string, id: string) =>
          campaignId === 'campaign-1' && kind === 'npc' && id === 'ferryman'
            ? { campaignId, refKind: kind, refId: id, displayName: 'Old Ferryman', status: 'active', metadataJson: '{}' }
            : null
        )
      }
    });

    expect(resolver.assertResolvable({ kind: 'character', id: 'pc-1' })).toEqual({ kind: 'character', id: 'pc-1' });
    expect(resolver.assertResolvable({ kind: 'campaign', id: 'campaign-1' })).toEqual({ kind: 'campaign', id: 'campaign-1' });
    expect(resolver.assertResolvable({ kind: 'npc', id: 'ferryman' })).toEqual({ kind: 'npc', id: 'ferryman' });
    expect(() => resolver.assertResolvable({ kind: 'location', id: 'river-dock' })).toThrow(/Narrative ref not found/i);
  });
});
```

Create `tests/narrative-state/service.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createNarrativeStateService } from '../../src/narrative-state/service.js';

function createService() {
  return createNarrativeStateService({
    campaignId: 'campaign-1',
    definitions: {
      relationshipKinds: [
        {
          id: 'trust',
          sourceKinds: ['character', 'npc'],
          targetKinds: ['character', 'npc'],
          directional: true,
          valueMode: 'integer',
          defaultVisibility: 'public',
          allowVisibilityOverride: false
        }
      ],
      consequenceKinds: [
        {
          id: 'favor_owed',
          subjectKinds: ['character', 'campaign'],
          targetKinds: ['npc', 'campaign'],
          scopes: ['campaign'],
          detailSchema: 'favor_owed',
          defaultVisibility: 'owner_audit',
          allowedVisibilityOverrides: ['gm_hidden', 'reveal_later']
        }
      ],
      threadKinds: [
        {
          id: 'unresolved_debt',
          subjectKinds: ['character', 'campaign'],
          targetKinds: ['npc', 'location', 'campaign'],
          defaultVisibility: 'public',
          allowVisibilityOverride: true
        }
      ]
    },
    resolver: {
      assertResolvable: vi.fn((ref) => ref)
    },
    refs: {
      register: vi.fn(),
      get: vi.fn()
    },
    relationships: {
      upsert: vi.fn(() => ({ id: 'rel-1' })),
      get: vi.fn(() => ({ id: 'rel-1', status: 'active', promotion: 'none' })),
      listByCampaign: vi.fn(() => []),
      updatePromotion: vi.fn(),
      updateStatus: vi.fn()
    },
    consequences: {
      create: vi.fn(() => ({ id: 'con-1' })),
      get: vi.fn(() => ({ id: 'con-1', status: 'active', promotion: 'none' })),
      listByCampaign: vi.fn(() => []),
      updatePromotion: vi.fn(),
      updateStatus: vi.fn()
    },
    threads: {
      create: vi.fn(() => ({ id: 'thr-1' })),
      get: vi.fn(() => ({ id: 'thr-1', status: 'open', promotion: 'none' })),
      listByCampaign: vi.fn(() => []),
      update: vi.fn(),
      updatePromotion: vi.fn(),
      updateStatus: vi.fn()
    }
  });
}

describe('createNarrativeStateService', () => {
  it('enforces role-aware kind validation and visibility override rules', () => {
    const service = createService();

    expect(() =>
      service.upsertRelationshipState({
        kind: 'trust',
        source: { kind: 'location', id: 'river-dock' },
        target: { kind: 'character', id: 'pc-1' },
        summary: 'Invalid source role.',
        visibility: 'public'
      })
    ).toThrow(/source ref kind/i);

    expect(() =>
      service.recordNarrativeConsequence({
        kind: 'favor_owed',
        subject: { kind: 'character', id: 'pc-1' },
        target: { kind: 'npc', id: 'ferryman' },
        scope: 'campaign',
        summary: 'Trying to force public visibility.',
        visibility: 'public',
        detail: { state: 'open' }
      })
    ).toThrow(/visibility override/i);
  });

  it('requires explicit promotion and explicit terminal transitions', () => {
    const service = createService();

    expect(() =>
      service.resolveNarrativeState({
        stateType: 'thread',
        stateId: 'thr-1',
        terminalStatus: 'retired',
        reasonCode: 'cleanup'
      })
    ).toThrow(/invalid terminal transition/i);

    expect(() =>
      service.promoteNarrativeState({
        stateType: 'relationship',
        stateId: 'rel-1',
        promotion: 'gm_context'
      })
    ).not.toThrow();
  });
});
```

Use expectations like:

```ts
    expect(() =>
      service.upsertRelationshipState({
        kind: 'trust',
        source: { kind: 'location', id: 'river-dock' },
        target: { kind: 'character', id: 'pc-1' },
        summary: 'Invalid source role.',
        visibility: 'public'
      })
    ).toThrow(/source ref kind/i);

    expect(() =>
      service.recordNarrativeConsequence({
        kind: 'favor_owed',
        subject: { kind: 'character', id: 'pc-1' },
        target: { kind: 'npc', id: 'ferryman' },
        scope: 'campaign',
        summary: 'Trying to force public visibility.',
        visibility: 'public',
        detail: { state: 'open' }
      })
    ).toThrow(/visibility override/i);
```

- [ ] **Step 2: Run the targeted narrative service tests to verify failure**

Run:

```bash
./node_modules/.bin/vitest run tests/narrative-state/ref-resolver.test.ts tests/narrative-state/service.test.ts
```

Expected: FAIL because the resolver and service do not exist.

- [ ] **Step 3: Implement the ref resolver and semantic narrative-state service**

Create `src/narrative-state/ref-resolver.ts`:

```ts
import type { NarrativeRef } from './service.js';

export function createNarrativeRefResolver(input: {
  campaignId: string;
  campaigns: { get(id: string): { id: string } | null };
  characters: { get(id: string): { id: string; campaignId: string } | null };
  narrativeRefs: {
    get(
      campaignId: string,
      refKind: 'npc' | 'location',
      refId: string
    ): { status: 'active' | 'retired' } | null;
  };
}) {
  return {
    assertResolvable(ref: NarrativeRef) {
      if (ref.kind === 'campaign') {
        if (ref.id !== input.campaignId || !input.campaigns.get(ref.id)) {
          throw new Error(`Narrative ref not found: ${ref.kind}:${ref.id}`);
        }
        return ref;
      }

      if (ref.kind === 'character') {
        const character = input.characters.get(ref.id);
        if (!character || character.campaignId !== input.campaignId) {
          throw new Error(`Narrative ref not found: ${ref.kind}:${ref.id}`);
        }
        return ref;
      }

      const row = input.narrativeRefs.get(input.campaignId, ref.kind, ref.id);
      if (!row || row.status !== 'active') {
        throw new Error(`Narrative ref not found: ${ref.kind}:${ref.id}`);
      }

      return ref;
    }
  };
}
```

Create `src/narrative-state/service.ts` with these public types, constructor shape, and semantic methods:

```ts
import { randomUUID } from 'node:crypto';
import type { Visibility } from '../audit/types.js';
import type { NarrativeDefinitionsDocument } from './types.js';

export type NarrativeRef =
  | { kind: 'character'; id: string }
  | { kind: 'npc'; id: string }
  | { kind: 'location'; id: string }
  | { kind: 'campaign'; id: string };

type Promotion = 'none' | 'gm_context' | 'mechanical_candidate';

function assertVisibilityAllowed(
  definition: { allowVisibilityOverride?: boolean; allowedVisibilityOverrides?: Visibility[]; defaultVisibility: Visibility },
  requested: Visibility
) {
  if (requested === definition.defaultVisibility) {
    return;
  }

  if ('allowedVisibilityOverrides' in definition) {
    if (!definition.allowedVisibilityOverrides?.includes(requested)) {
      throw new Error(`Invalid visibility override for kind`);
    }
    return;
  }

  if (definition.allowVisibilityOverride !== true) {
    throw new Error(`Invalid visibility override for kind`);
  }
}

function assertTerminalStatusAllowed(
  stateType: 'relationship' | 'consequence' | 'thread',
  terminalStatus: 'resolved' | 'superseded' | 'retired' | 'closed'
) {
  const allowed = {
    relationship: ['retired', 'superseded'],
    consequence: ['resolved', 'superseded', 'retired'],
    thread: ['resolved', 'closed', 'superseded']
  } as const;

  if (!allowed[stateType].includes(terminalStatus as never)) {
    throw new Error(`Invalid terminal transition for ${stateType}`);
  }
}

export function createNarrativeStateService(input: {
  campaignId: string;
  definitions?: NarrativeDefinitionsDocument;
  resolver: {
    assertResolvable(ref: NarrativeRef): NarrativeRef;
  };
  refs: {
    register(input: {
      campaignId: string;
      refKind: 'npc' | 'location';
      refId: string;
      displayName: string;
      status: 'active' | 'retired';
      metadataJson: string;
    }): void;
  };
  relationships: {
    upsert(input: Record<string, unknown>): unknown;
    get(id: string): { id: string; status: string; promotion: string } | null;
    listByCampaign(campaignId: string): unknown[];
    updatePromotion(id: string, promotion: Promotion): void;
    updateStatus(id: string, status: 'active' | 'retired' | 'superseded'): void;
  };
  consequences: {
    create(input: Record<string, unknown>): unknown;
    get(id: string): { id: string; status: string; promotion: string } | null;
    listByCampaign(campaignId: string): unknown[];
    updatePromotion(id: string, promotion: Promotion): void;
    updateStatus(id: string, status: 'active' | 'resolved' | 'superseded' | 'retired'): void;
  };
  threads: {
    create(input: Record<string, unknown>): unknown;
    get(id: string): { id: string; status: string; promotion: string } | null;
    listByCampaign(campaignId: string): unknown[];
    update(input: Record<string, unknown>): unknown;
    updatePromotion(id: string, promotion: Promotion): void;
    updateStatus(id: string, status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded'): void;
  };
}) {
  return {
    registerNarrativeRef(input: {
      refKind: 'npc' | 'location';
      refId: string;
      displayName: string;
      metadata?: Record<string, unknown>;
    }) {},
    upsertRelationshipState(input: {
      kind: string;
      source: NarrativeRef;
      target: NarrativeRef;
      summary: string;
      visibility?: Visibility;
      promotion?: Promotion;
      strengthValue?: number;
      rankKey?: string;
    }) {},
    recordNarrativeConsequence(input: {
      kind: string;
      subject?: NarrativeRef;
      target?: NarrativeRef;
      scope: 'scene' | 'session' | 'campaign';
      summary: string;
      detail: Record<string, unknown>;
      visibility?: Visibility;
      promotion?: Promotion;
    }) {},
    advanceNarrativeThread(input: {
      threadId?: string;
      kind: string;
      title: string;
      subject?: NarrativeRef;
      target?: NarrativeRef;
      summary: string;
      visibility?: Visibility;
      promotion?: Promotion;
      nextStatus?: 'open' | 'advanced';
    }) {},
    promoteNarrativeState(input: {
      stateType: 'relationship' | 'consequence' | 'thread';
      stateId: string;
      promotion: Promotion;
    }) {},
    resolveNarrativeState(input: {
      stateType: 'relationship' | 'consequence' | 'thread';
      stateId: string;
      terminalStatus: 'resolved' | 'superseded' | 'retired' | 'closed';
      reasonCode: string;
      replacementStateId?: string;
    }) {},
    listNarrativeState() {}
  };
}
```

Implement each method so that:

- refs are resolved before commit
- role-aware kind constraints are enforced
- visibility follows the kind definition override rules
- `promotion` changes are explicit
- `resolveNarrativeState` records `fromStatus`, `toStatus`, `reasonCode`, and optional `replacementStateId`
- `upsertRelationshipState` uses the natural edge key
- `recordNarrativeConsequence` is append/create-only
- `advanceNarrativeThread` updates by explicit `threadId` when present, otherwise creates a new thread

- [ ] **Step 4: Run the targeted resolver and service tests to verify the narrative logic passes**

Run:

```bash
./node_modules/.bin/vitest run tests/narrative-state/ref-resolver.test.ts tests/narrative-state/service.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit the service layer**

Run:

```bash
git add src/narrative-state/ref-resolver.ts src/narrative-state/service.ts tests/narrative-state/ref-resolver.test.ts tests/narrative-state/service.test.ts
git commit -m "feat: add narrative state services"
```

## Task 4: Project Bounded Narrative Context Into The GM Packet

**Files:**
- Create: `src/narrative-state/context-service.ts`
- Modify: `src/memory/context-packet.ts`
- Modify: `src/app/bootstrap.ts`
- Create: `tests/narrative-state/context-service.test.ts`
- Modify: `tests/memory/context-packet.test.ts`
- Modify: `tests/gm/codex-gm.test.ts`
- Modify: `tests/app/live-session.test.ts`

- [ ] **Step 1: Write the failing context projection tests**

Create `tests/narrative-state/context-service.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createNarrativeContextService } from '../../src/narrative-state/context-service.js';

describe('createNarrativeContextService', () => {
  it('returns only promoted or directly relevant active narrative state', () => {
    const service = createNarrativeContextService({
      campaignId: 'campaign-1',
      relationships: {
        listByCampaign: () => [
          {
            id: 'rel-1',
            campaignId: 'campaign-1',
            kind: 'trust',
            sourceRefKind: 'character',
            sourceRefId: 'pc-1',
            targetRefKind: 'npc',
            targetRefId: 'ferryman',
            summary: 'The ferryman trusts the scout.',
            visibility: 'public',
            promotion: 'gm_context',
            status: 'active',
            strengthValue: 2,
            rankKey: null
          }
        ]
      },
      consequences: { listByCampaign: () => [] },
      threads: { listByCampaign: () => [] }
    });

    expect(
      service.buildNarrativeContext({
        sceneRefIds: {
          npcIds: ['ferryman'],
          locationId: 'river-dock'
        },
        partyCharacterIds: ['pc-1'],
        perCategoryLimit: 3
      })
    ).toEqual({
      relationships: [expect.objectContaining({ id: 'rel-1' })],
      consequences: [],
      threads: [],
      promotedContext: [
        expect.objectContaining({
          stateId: 'rel-1',
          stateType: 'relationship',
          promotion: 'gm_context'
        })
      ]
    });
  });
});
```

Update `tests/memory/context-packet.test.ts` to expect a `narrative` section:

```ts
      narrative: {
        relationships: [],
        consequences: [],
        threads: [],
        promotedContext: []
      }
```

Update `tests/gm/codex-gm.test.ts` with:

```ts
    expect(run).toHaveBeenCalledWith(
      expect.stringContaining('"narrative": {')
    );
```

Add a live-session assertion in `tests/app/live-session.test.ts`:

```ts
          expect(context.contextPacket.narrative.promotedContext).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                promotion: 'gm_context'
              })
            ])
          );
```

- [ ] **Step 2: Run the targeted context tests to verify failure**

Run:

```bash
./node_modules/.bin/vitest run tests/narrative-state/context-service.test.ts tests/memory/context-packet.test.ts tests/gm/codex-gm.test.ts tests/app/live-session.test.ts
```

Expected: FAIL because the context service and `contextPacket.narrative` do not exist.

- [ ] **Step 3: Implement the context service and wire the GM packet**

Create `src/narrative-state/context-service.ts`:

```ts
import type { Visibility } from '../audit/types.js';

export type NarrativeContextPacket = {
  relationships: Array<Record<string, unknown>>;
  consequences: Array<Record<string, unknown>>;
  threads: Array<Record<string, unknown>>;
  promotedContext: Array<{
    stateId: string;
    stateType: 'relationship' | 'consequence' | 'thread';
    summary: string;
    visibility: Visibility;
    promotion: 'gm_context' | 'mechanical_candidate';
  }>;
};

function isDirectlyRelevant(
  row: {
    sourceRefKind?: string | null;
    sourceRefId?: string | null;
    subjectRefKind?: string | null;
    subjectRefId?: string | null;
    targetRefKind?: string | null;
    targetRefId?: string | null;
  },
  input: { partyCharacterIds: string[]; npcIds: string[]; locationId: string | null }
) {
  const relevantIds = new Set([
    ...input.partyCharacterIds.map((id) => `character:${id}`),
    ...input.npcIds.map((id) => `npc:${id}`),
    ...(input.locationId ? [`location:${input.locationId}`] : [])
  ]);

  const refs = [
    row.sourceRefKind && row.sourceRefId ? `${row.sourceRefKind}:${row.sourceRefId}` : null,
    row.subjectRefKind && row.subjectRefId ? `${row.subjectRefKind}:${row.subjectRefId}` : null,
    row.targetRefKind && row.targetRefId ? `${row.targetRefKind}:${row.targetRefId}` : null
  ].filter(Boolean);

  return refs.some((ref) => relevantIds.has(ref as string));
}

export function createNarrativeContextService(input: {
  campaignId: string;
  relationships: { listByCampaign(campaignId: string): Array<Record<string, unknown>> };
  consequences: { listByCampaign(campaignId: string): Array<Record<string, unknown>> };
  threads: { listByCampaign(campaignId: string): Array<Record<string, unknown>> };
}) {
  return {
    buildNarrativeContext(inputArgs: {
      sceneRefIds: { npcIds: string[]; locationId: string | null };
      partyCharacterIds: string[];
      perCategoryLimit: number;
    }) {
      return {
        relationships: [],
        consequences: [],
        threads: [],
        promotedContext: []
      } satisfies NarrativeContextPacket;
    }
  };
}
```

Update `src/memory/context-packet.ts`:

```ts
import type { NarrativeContextPacket } from '../narrative-state/context-service.js';

export type ContextPacket<TParty extends Record<string, unknown> = CharacterSummary> = {
  rules: Array<{ title: string; text: string }>;
  scene: SceneState;
  cadence: CadenceSnapshot;
  narrative: NarrativeContextPacket;
  party: TParty[];
  recap: string;
  recentDialogue: string[];
  enginePolicy: GmEnginePolicy;
  policySummary: GmPolicySummary;
};
```

Update `src/app/bootstrap.ts` to instantiate `createNarrativeContextService(...)` beside the existing cadence and character-state services, then pass:

```ts
          narrative: narrativeContextService.buildNarrativeContext({
            sceneRefIds: {
              npcIds: (sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE).activeNpcIds,
              locationId: (sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE).locationId
            },
            partyCharacterIds: listScopedCharacterSummaries().map((summary) => summary.id),
            perCategoryLimit: 3
          }),
```

- [ ] **Step 4: Run the targeted context tests to verify packet projection passes**

Run:

```bash
./node_modules/.bin/vitest run tests/narrative-state/context-service.test.ts tests/memory/context-packet.test.ts tests/gm/codex-gm.test.ts tests/app/live-session.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit bounded context projection**

Run:

```bash
git add src/narrative-state/context-service.ts src/memory/context-packet.ts src/app/bootstrap.ts tests/narrative-state/context-service.test.ts tests/memory/context-packet.test.ts tests/gm/codex-gm.test.ts tests/app/live-session.test.ts
git commit -m "feat: project narrative state into gm context"
```

## Task 5: Expose Narrative Tools, Mirror Audit Events, And Link Explain-Turn State IDs

**Files:**
- Create: `src/db/migrations/0012_turn_explanation_state_ids.sql`
- Create: `src/engine/narrative-tool-adapter.ts`
- Modify: `src/audit/types.ts`
- Modify: `src/audit/turn-audit.ts`
- Modify: `src/audit/explain-turn.ts`
- Modify: `src/db/repositories/explanation-repository.ts`
- Modify: `src/engine/tool-registry.ts`
- Modify: `src/engine/persistent-tool-registry.ts`
- Modify: `src/app/bootstrap.ts`
- Modify: `src/mcp/server.ts`
- Create: `tests/engine/narrative-tool-adapter.test.ts`
- Modify: `tests/engine/tool-registry.test.ts`
- Modify: `tests/engine/persistent-tool-registry.test.ts`
- Modify: `tests/mcp/server.test.ts`
- Modify: `tests/audit/turn-audit.test.ts`
- Modify: `tests/app/live-session.test.ts`
- Modify: `tests/db/game-db.test.ts`

- [ ] **Step 1: Write the failing tool, audit, and live-session tests**

Create `tests/engine/narrative-tool-adapter.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createNarrativeToolAdapter } from '../../src/engine/narrative-tool-adapter.js';

describe('createNarrativeToolAdapter', () => {
  it('mirrors narrative ref registration and state mutations into event_log with turn metadata', async () => {
    const eventLog = { append: vi.fn(() => 41) };
    const explanations = { create: vi.fn() };
    const narrativeService = {
      registerNarrativeRef: vi.fn(() => ({ refKind: 'npc', refId: 'ferryman', displayName: 'Old Ferryman', status: 'active' })),
      upsertRelationshipState: vi.fn(() => ({ id: 'rel-1', kind: 'trust', visibility: 'public' })),
      recordNarrativeConsequence: vi.fn(),
      advanceNarrativeThread: vi.fn(),
      promoteNarrativeState: vi.fn(),
      resolveNarrativeState: vi.fn(),
      listNarrativeState: vi.fn()
    };

    const adapter = createNarrativeToolAdapter({
      sessionId: 'session-1',
      eventLog,
      explanations,
      narrativeService,
      getEventMetadata: () => ({ turnId: 'turn-1', policyVersionId: 1 }),
      transaction: (work) => work()
    });

    await adapter.handlers.upsertRelationshipState({
      kind: 'trust',
      source: { kind: 'character', id: 'pc-1' },
      target: { kind: 'npc', id: 'ferryman' },
      summary: 'The ferryman trusts the scout.',
      visibility: 'public'
    });

    expect(eventLog.append).toHaveBeenCalledWith(
      'session-1',
      'relationship_state_changed',
      expect.objectContaining({
        stateId: 'rel-1',
        kind: 'trust'
      }),
      'public',
      { turnId: 'turn-1', policyVersionId: 1 }
    );
  });
});
```

Use expectations like:

```ts
    expect(eventLog.append).toHaveBeenCalledWith(
      'session-1',
      'relationship_state_changed',
      expect.objectContaining({
        stateId: 'rel-1',
        kind: 'trust'
      }),
      'public',
      { turnId: 'turn-1', policyVersionId: 1 }
    );
```

Update `tests/engine/tool-registry.test.ts` and `tests/mcp/server.test.ts` to cover:

```ts
await registry.execute('register_narrative_ref', {
  refKind: 'npc',
  refId: 'ferryman',
  displayName: 'Old Ferryman'
});

await registry.execute('upsert_relationship_state', {
  kind: 'trust',
  source: { kind: 'character', id: 'pc-1' },
  target: { kind: 'npc', id: 'ferryman' },
  summary: 'The ferryman trusts the scout.',
  visibility: 'public'
});

await registry.execute('record_narrative_influence', {
  stateIds: ['rel-1'],
  summary: 'Granted advantage because the ferryman trusts the scout.',
  outcomeEventId: 22
});
```

Update `tests/audit/turn-audit.test.ts` to expect `stateIds` on structured explanations:

```ts
      expect.objectContaining({
        decisionKind: 'narrative_influence',
        stateIds: ['rel-1']
      })
```

Update `tests/app/live-session.test.ts` with one full-turn path that:

- registers an `npc` ref
- writes a relationship and a thread
- promotes the relationship to `mechanical_candidate`
- resolves the thread with `terminalStatus: 'closed'`
- records a `narrative_influence`
- verifies `/audit` contains the mirrored event kinds
- verifies `/explain-turn latest` contains `decisionKind: "narrative_influence"` and `stateIds`

- [ ] **Step 2: Run the targeted tool and audit tests to verify failure**

Run:

```bash
./node_modules/.bin/vitest run tests/engine/narrative-tool-adapter.test.ts tests/engine/tool-registry.test.ts tests/engine/persistent-tool-registry.test.ts tests/mcp/server.test.ts tests/audit/turn-audit.test.ts tests/app/live-session.test.ts tests/db/game-db.test.ts
```

Expected: FAIL because the narrative tools, explanation state id storage, and adapter do not exist.

- [ ] **Step 3: Implement the tool surface, event mirroring, and explanation linkage**

Create `src/db/migrations/0012_turn_explanation_state_ids.sql`:

```sql
ALTER TABLE turn_explanations
ADD COLUMN state_ids_json TEXT NOT NULL DEFAULT '[]';
```

Update `src/audit/types.ts`:

```ts
export type OwnerAuditEntry = {
  explanationRef: string;
  eventId: number;
  turnId: string;
  policyVersionId: number;
  visibility: Visibility;
  decisionKind: string;
  summary: string;
  outcomeEventId: number | null;
  stateIds: string[];
  createdAt: string;
};
```

Update `src/db/repositories/explanation-repository.ts`:

```ts
const EXPLANATION_COLUMNS = `
  explanation_ref AS explanationRef,
  event_log_id AS eventId,
  turn_explanations.turn_id AS turnId,
  turn_explanations.policy_version_id AS policyVersionId,
  turn_explanations.visibility AS visibility,
  turn_explanations.decision_kind AS decisionKind,
  turn_explanations.summary AS summary,
  turn_explanations.outcome_event_id AS outcomeEventId,
  turn_explanations.state_ids_json AS stateIdsJson,
  turn_explanations.created_at AS createdAt
`;

// on create:
state_ids_json
...
JSON.stringify(input.stateIds ?? [])
```

Parse `stateIdsJson` into `stateIds: string[]` on reads.

Create `src/engine/narrative-tool-adapter.ts` with one small mirroring helper plus the public handlers:

```ts
export function createNarrativeToolAdapter(input: {
  sessionId: string;
  eventLog: EventLogLike;
  explanations: ExplanationRepoLike;
  narrativeService: NarrativeStateService;
  getEventMetadata?: () => { turnId: string; policyVersionId: number } | undefined;
  transaction: <T>(work: () => T) => T;
}) {
  const appendNarrativeEvent = (
    kind: string,
    payload: Record<string, unknown>,
    visibility: 'public' | 'gm_hidden' | 'owner_audit' | 'reveal_later'
  ) => {
    return input.eventLog.append(
      input.sessionId,
      kind,
      payload,
      visibility,
      input.getEventMetadata?.()
    );
  };

  return {
    handlers: {
      async registerNarrativeRef(toolInput) {
        return input.transaction(() => {
          const result = input.narrativeService.registerNarrativeRef(toolInput);
          appendNarrativeEvent(
            'narrative_ref_registered',
            {
              refKind: result.refKind,
              refId: result.refId,
              displayName: result.displayName
            },
            'owner_audit'
          );
          return result;
        });
      },
      async upsertRelationshipState(toolInput) {
        return input.transaction(() => {
          const result = input.narrativeService.upsertRelationshipState(toolInput);
          appendNarrativeEvent(
            'relationship_state_changed',
            {
              stateId: result.id,
              kind: result.kind,
              source: result.source,
              target: result.target,
              summary: result.summary
            },
            result.visibility
          );
          return result;
        });
      },
      async recordNarrativeConsequence(toolInput) {
        return input.transaction(() => {
          const result = input.narrativeService.recordNarrativeConsequence(toolInput);
          appendNarrativeEvent(
            'narrative_consequence_recorded',
            {
              stateId: result.id,
              kind: result.kind,
              scope: result.scope,
              summary: result.summary
            },
            result.visibility
          );
          return result;
        });
      },
      async advanceNarrativeThread(toolInput) {
        return input.transaction(() => {
          const result = input.narrativeService.advanceNarrativeThread(toolInput);
          appendNarrativeEvent(
            'narrative_thread_changed',
            {
              stateId: result.id,
              kind: result.kind,
              title: result.title,
              status: result.status
            },
            result.visibility
          );
          return result;
        });
      },
      async promoteNarrativeState(toolInput) {
        return input.transaction(() => {
          const result = input.narrativeService.promoteNarrativeState(toolInput);
          appendNarrativeEvent(
            'narrative_state_promoted',
            {
              stateType: toolInput.stateType,
              stateId: toolInput.stateId,
              promotion: result.promotion
            },
            result.visibility
          );
          return result;
        });
      },
      async resolveNarrativeState(toolInput) {
        return input.transaction(() => {
          const result = input.narrativeService.resolveNarrativeState(toolInput);
          appendNarrativeEvent(
            'narrative_state_resolved',
            {
              stateType: toolInput.stateType,
              stateId: toolInput.stateId,
              fromStatus: result.fromStatus,
              toStatus: result.toStatus,
              reasonCode: result.reasonCode,
              ...(result.replacementStateId
                ? { replacementStateId: result.replacementStateId }
                : {})
            },
            result.visibility
          );
          return result;
        });
      },
      async listNarrativeState(toolInput) {
        return input.narrativeService.listNarrativeState(toolInput);
      },
      async recordNarrativeInfluence({
        stateIds,
        summary,
        outcomeEventId
      }) {
        return input.transaction(() => {
          const metadata = input.getEventMetadata?.();
          if (!metadata) {
            throw new Error('Narrative influence recording requires active turn metadata');
          }

          const eventId = input.eventLog.append(
            input.sessionId,
            'narrative_influence_recorded',
            { stateIds, summary, outcomeEventId },
            'owner_audit',
            metadata
          );

          input.explanations.create({
            explanationRef: `narrative-influence-${eventId}`,
            eventId,
            turnId: metadata.turnId,
            policyVersionId: metadata.policyVersionId,
            visibility: 'owner_audit',
            decisionKind: 'narrative_influence',
            summary,
            outcomeEventId,
            stateIds
          });

          return { ok: true as const, eventId };
        });
      }
    }
  };
}
```

Update `src/engine/tool-registry.ts` to add the new input types and switch cases:

```ts
export type RegisterNarrativeRefToolInput = {
  refKind: 'npc' | 'location';
  refId: string;
  displayName: string;
  metadata?: Record<string, unknown>;
};

export type RecordNarrativeInfluenceToolInput = {
  stateIds: string[];
  summary: string;
  outcomeEventId: number;
};

// switch cases:
case 'register_narrative_ref':
case 'upsert_relationship_state':
case 'record_narrative_consequence':
case 'advance_narrative_thread':
case 'promote_narrative_state':
case 'resolve_narrative_state':
case 'list_narrative_state':
case 'record_narrative_influence':
```

Update `src/app/bootstrap.ts` and `src/engine/persistent-tool-registry.ts` to instantiate `createNarrativeToolAdapter(...)` beside the existing runtime adapter and spread `...narrativeToolAdapter.handlers` into the tool registry.

Update `src/mcp/server.ts` with schemas and registrations for all Epic 7 tools, including the internal audit helper:

```ts
server.registerTool(
  'register_narrative_ref',
  {
    description: 'Register a campaign-valid npc or location narrative reference.',
    inputSchema: {
      refKind: z.enum(['npc', 'location']),
      refId: z.string().min(1),
      displayName: z.string().min(1),
      metadata: z.record(z.string(), z.unknown()).optional()
    },
    outputSchema: {
      refKind: z.enum(['npc', 'location']),
      refId: z.string().min(1),
      displayName: z.string().min(1),
      status: z.enum(['active', 'retired'])
    }
  },
  async (input) => buildReply(await registry.execute('register_narrative_ref', input as Record<string, unknown>))
);
```

- [ ] **Step 4: Run the targeted tool and audit tests to verify Epic 7 runtime wiring passes**

Run:

```bash
./node_modules/.bin/vitest run tests/engine/narrative-tool-adapter.test.ts tests/engine/tool-registry.test.ts tests/engine/persistent-tool-registry.test.ts tests/mcp/server.test.ts tests/audit/turn-audit.test.ts tests/app/live-session.test.ts tests/db/game-db.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit the runtime tool and explain integration**

Run:

```bash
git add src/db/migrations/0012_turn_explanation_state_ids.sql src/engine/narrative-tool-adapter.ts src/audit/types.ts src/audit/turn-audit.ts src/audit/explain-turn.ts src/db/repositories/explanation-repository.ts src/engine/tool-registry.ts src/engine/persistent-tool-registry.ts src/app/bootstrap.ts src/mcp/server.ts tests/engine/narrative-tool-adapter.test.ts tests/engine/tool-registry.test.ts tests/engine/persistent-tool-registry.test.ts tests/mcp/server.test.ts tests/audit/turn-audit.test.ts tests/app/live-session.test.ts tests/db/game-db.test.ts
git commit -m "feat: wire narrative tools and audit flow"
```

## Task 6: Update Docs And Run Full Verification

**Files:**
- Modify: `README.md`
- Modify: `docs/current-state.md`
- Modify: `docs/architecture/overview.md`
- Modify: `docs/platform-readiness-epics.md`

- [ ] **Step 1: Update user-facing and architecture docs**

Update `README.md` V1 features with:

```md
- durable narrative state for relationships, consequences, and threads with visibility-aware audit support
```

Update `docs/current-state.md` summary and “What Exists Today” with:

```md
- persist typed narrative relationship, consequence, and thread state
- register campaign-valid NPC and location narrative refs
- promote bounded narrative state into the GM context packet
- link narrative influence to owner-facing turn explanations
```

Update `docs/architecture/overview.md` “Major Subsystems” and “Persistence And Audit” sections to mention:

```md
- `src/narrative-state/`
- narrative ref catalog plus current-state tables
- bounded narrative context assembly
```

Update `docs/platform-readiness-epics.md`:

```md
## Epic 7: Narrative Consequence And Relationship State

Status: done
```

- [ ] **Step 2: Run module validation for both shipped packs**

Run:

```bash
npm run module:check -- example-fantasy@0.2.0
npm run module:check -- reference-adventure@0.1.0
```

Expected: PASS for both. `example-fantasy` exercises the new optional narrative seam; `reference-adventure` proves the seam remains optional.

- [ ] **Step 3: Run the targeted Epic 7 regression set**

Run:

```bash
./node_modules/.bin/vitest run tests/narrative-state/definition-loader.test.ts tests/narrative-state/ref-resolver.test.ts tests/narrative-state/service.test.ts tests/narrative-state/context-service.test.ts tests/db/narrative-state-repositories.test.ts tests/engine/narrative-tool-adapter.test.ts tests/engine/tool-registry.test.ts tests/engine/persistent-tool-registry.test.ts tests/mcp/server.test.ts tests/memory/context-packet.test.ts tests/gm/codex-gm.test.ts tests/audit/turn-audit.test.ts tests/app/live-session.test.ts
```

Expected: PASS.

- [ ] **Step 4: Run full repo verification**

Run:

```bash
npm run check
npm test
```

Expected: PASS.

- [ ] **Step 5: Commit the doc updates and verification-complete implementation**

Run:

```bash
git add README.md docs/current-state.md docs/architecture/overview.md docs/platform-readiness-epics.md
git commit -m "docs: record narrative state support"
```
