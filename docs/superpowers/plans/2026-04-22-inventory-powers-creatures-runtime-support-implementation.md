# Inventory, Powers, And Creatures Runtime Support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the smallest Phase 1 runtime support for runtime-owned item state, granted versus prepared power access, and encounter-scoped creature instantiation without turning the platform into a broad actor runtime.

**Architecture:** Introduce one explicit narrow `RuntimeSubjectRef` bridge for shared mechanics hooks, move subject-scoped resources and effects onto explicit subject identity, add runtime-owned item and prepared-power collections for characters, and add a light encounter-entity runtime that seeds shared mechanics state while preserving stable linkage to creature blueprints. Keep GM-facing inventory and power reads on collection state directly, and use projection refresh only to feed existing mechanics-facing totals.

**Tech Stack:** TypeScript, SQLite migrations, Zod schemas, Vitest

---

## File Structure

### New files

- `src/runtime-subjects/types.ts`
  Defines the explicit narrow subject union and helper schemas.
- `tests/runtime-subjects/types.test.ts`
  Locks the subject seam to `character` and `encounter_entity`.
- `src/db/migrations/0017_runtime_subjects_owned_collections_and_entities.sql`
  Adds subject-aware runtime state tables, owned collection tables, and encounter-entity tables.
- `src/db/repositories/runtime-subject-resource-repository.ts`
  Subject-aware resource state persistence.
- `src/db/repositories/runtime-subject-effect-repository.ts`
  Subject-aware effect state persistence.
- `src/db/repositories/owned-item-repository.ts`
  Canonical item-instance storage with location and assignment.
- `src/db/repositories/prepared-power-repository.ts`
  Canonical prepared-power storage.
- `src/db/repositories/encounter-entity-repository.ts`
  Encounter-scoped instantiated entity persistence.
- `src/owned-runtime-collections/types.ts`
  Collection DTOs and legality result shapes.
- `src/owned-runtime-collections/service.ts`
  Item mutation, prepared-power mutation, GM-facing reads, and reload reconciliation.
- `tests/owned-runtime-collections/service.test.ts`
  Regression coverage for canonical item and prepared-power state.
- `src/entity-instantiation/types.ts`
  Encounter-entity DTOs and spawn/removal result shapes.
- `src/entity-instantiation/service.ts`
  Spawn, summary projection, and deterministic cleanup.
- `tests/entity-instantiation/service.test.ts`
  Regression coverage for spawn, summary projection, and despawn cleanup.

### Modified files

- `src/cadence/types.ts`
  Replace optional `characterId` combatant linkage with explicit subject refs.
- `src/resolution/types.ts`
  Replace `*CharacterId` request fields with explicit subject refs.
- `src/resolution/service.ts`
  Resolve participants through the subject seam instead of character-only lookup.
- `src/character-state/projection-service.ts`
  Reconcile subject-scoped resources and support projection refresh triggers.
- `src/character-state/resource-state-service.ts`
  Accept `RuntimeSubjectRef` for mutations and reads.
- `src/character-state/effect-state-service.ts`
  Accept `RuntimeSubjectRef` for mutations and reads.
- `src/character-state/recovery-service.ts`
  Route recovery application through subject-aware resource/effect services.
- `src/characters/service.ts`
  Preserve owned collection rows across reload and trigger legality revalidation.
- `src/engine/runtime-tool-adapter.ts`
  Expose subject-aware mechanics handlers plus collection and entity operations.
- `src/engine/tool-registry.ts`
  Validate new collection and entity tool inputs and subject-shaped resolution inputs.
- `src/engine/persistent-tool-registry.ts`
  Instantiate new repositories and services and wire them into the registry.
- `src/mcp/server.ts`
  Register new tool surfaces for collections and encounter entities.

### Test files to modify

- `tests/cadence/command-schema.test.ts`
- `tests/resolution/service.test.ts`
- `tests/character-state/resource-state-service.test.ts`
- `tests/character-state/effect-state-service.test.ts`
- `tests/characters/service.test.ts`
- `tests/engine/tool-registry.test.ts`
- `tests/engine/persistent-tool-registry.test.ts`
- `tests/mcp/server.test.ts`

## Task 1: Introduce The Narrow Subject Seam

**Files:**
- Create: `src/runtime-subjects/types.ts`
- Create: `tests/runtime-subjects/types.test.ts`
- Modify: `src/cadence/types.ts`
- Modify: `src/resolution/types.ts`
- Test: `tests/cadence/command-schema.test.ts`
- Test: `tests/resolution/service.test.ts`

- [ ] **Step 1: Write failing tests for the new subject schema and explicit subject fields**

```ts
import { describe, expect, it } from 'vitest';
import { runtimeSubjectRefSchema } from '../../src/runtime-subjects/types.js';

describe('runtimeSubjectRefSchema', () => {
  it('accepts the two Phase 1 subject kinds only', () => {
    expect(runtimeSubjectRefSchema.parse({ kind: 'character', id: 'pc_1' })).toEqual({
      kind: 'character',
      id: 'pc_1'
    });
    expect(
      runtimeSubjectRefSchema.parse({ kind: 'encounter_entity', id: 'wolf_1' })
    ).toEqual({
      kind: 'encounter_entity',
      id: 'wolf_1'
    });
    expect(() => runtimeSubjectRefSchema.parse({ kind: 'npc', id: 'n1' })).toThrow();
  });
});
```

```ts
it('accepts cadence combatants linked by explicit subject ref', () => {
  const parsed = cadenceCommandSchema.parse({
    kind: 'start_combat',
    counterKey: 'round',
    combatants: [
      {
        combatantId: 'pc_1',
        displayName: 'Ada',
        subject: { kind: 'character', id: 'pc_1' }
      },
      {
        combatantId: 'wolf_1',
        displayName: 'Wolf',
        subject: { kind: 'encounter_entity', id: 'wolf_1' }
      }
    ],
    initiativeOrder: [
      { combatantId: 'pc_1', rank: 1, score: 15 },
      { combatantId: 'wolf_1', rank: 2, score: 12 }
    ],
    activeCombatantId: 'pc_1'
  });

  expect(parsed.combatants[1].subject).toEqual({ kind: 'encounter_entity', id: 'wolf_1' });
});
```

```ts
it('requires explicit resolution subjects instead of character ids', () => {
  const request = {
    profileId: 'weapon_attack',
    actorSubject: { kind: 'character', id: 'pc_1' },
    opponentSubject: { kind: 'encounter_entity', id: 'wolf_1' },
    actor: { source: 'rolled', seed: 17 }
  };

  expect(request.actorSubject.kind).toBe('character');
  expect(request.opponentSubject.kind).toBe('encounter_entity');
});
```

- [ ] **Step 2: Run the targeted tests and verify they fail on missing subject types or schema mismatches**

Run: `./node_modules/.bin/vitest run tests/runtime-subjects/types.test.ts tests/cadence/command-schema.test.ts tests/resolution/service.test.ts`

Expected: FAIL with missing `runtime-subjects/types.ts` imports and schema errors for `subject` / `actorSubject`.

- [ ] **Step 3: Implement the narrow subject type and update cadence and resolution contracts**

```ts
// src/runtime-subjects/types.ts
import { z } from 'zod';

const subjectIdSchema = z.string().trim().min(1);

export const runtimeSubjectRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('character'), id: subjectIdSchema }).strict(),
  z.object({ kind: z.literal('encounter_entity'), id: subjectIdSchema }).strict()
]);

export type RuntimeSubjectRef = z.infer<typeof runtimeSubjectRefSchema>;
```

```ts
// src/cadence/types.ts
import { runtimeSubjectRefSchema, type RuntimeSubjectRef } from '../runtime-subjects/types.js';

const cadenceCombatantSchema = z
  .object({
    combatantId: definitionIdSchema,
    displayName: definitionIdSchema,
    subject: runtimeSubjectRefSchema.optional(),
    sideKey: definitionIdSchema.optional()
  })
  .strict();

export type CadenceCombatant = {
  combatantId: string;
  displayName: string;
  subject?: RuntimeSubjectRef;
  sideKey?: string;
};
```

```ts
// src/resolution/types.ts
import type { RuntimeSubjectRef } from '../runtime-subjects/types.js';

export type AttackResolutionRequest = {
  profileId: string;
  actorSubject: RuntimeSubjectRef;
  opponentSubject?: RuntimeSubjectRef;
  actor: ParticipantRequest;
  targetOverride?: AttackTarget;
  targetVisibility?: ResolutionVisibility;
  requestedClassification?: RequestedClassification;
};
```

- [ ] **Step 4: Update the resolution service tests and implementation to resolve explicit subjects**

```ts
// src/resolution/service.ts
type ResolutionSubject = {
  moduleSheet: Record<string, unknown>;
  derivedCache: Record<string, unknown>;
};

type ResolutionServiceOptions = {
  profiles: ResolutionProfile[];
  getSubject: (ref: RuntimeSubjectRef) => ResolutionSubject | null;
};

function getRuntimeSubject(ref: RuntimeSubjectRef) {
  const subject = options.getSubject(ref);
  if (!subject) {
    throw new Error(`Resolution subject not found: ${ref.kind}:${ref.id}`);
  }
  return subject;
}
```

```ts
// tests/resolution/service.test.ts
const service = createResolutionService({
  profiles,
  getSubject: (ref) =>
    ref.kind === 'character' && ref.id === 'pc_1'
      ? actor
      : ref.kind === 'encounter_entity' && ref.id === 'wolf_1'
        ? wolf
        : null
});
```

- [ ] **Step 5: Run the updated schema and resolution tests and commit**

Run: `./node_modules/.bin/vitest run tests/runtime-subjects/types.test.ts tests/cadence/command-schema.test.ts tests/resolution/service.test.ts`

Expected: PASS

```bash
git add src/runtime-subjects/types.ts src/cadence/types.ts src/resolution/types.ts src/resolution/service.ts tests/runtime-subjects/types.test.ts tests/cadence/command-schema.test.ts tests/resolution/service.test.ts
git commit -m "feat: add narrow runtime subject seam"
```

## Task 2: Move Resources And Effects To Explicit Subject Identity

**Files:**
- Create: `src/db/migrations/0017_runtime_subjects_owned_collections_and_entities.sql`
- Create: `src/db/repositories/runtime-subject-resource-repository.ts`
- Create: `src/db/repositories/runtime-subject-effect-repository.ts`
- Modify: `src/character-state/projection-service.ts`
- Modify: `src/character-state/resource-state-service.ts`
- Modify: `src/character-state/effect-state-service.ts`
- Modify: `src/character-state/recovery-service.ts`
- Test: `tests/character-state/resource-state-service.test.ts`
- Test: `tests/character-state/effect-state-service.test.ts`

- [ ] **Step 1: Write failing tests for subject-scoped resource and effect state**

```ts
it('stores resource state by explicit subject ref', () => {
  repo.upsert({
    subject: { kind: 'encounter_entity', id: 'wolf_1' },
    resourceId: 'hit_points',
    currentValue: 9,
    maxValue: 11,
    visibility: 'public'
  });

  expect(
    repo.get({ kind: 'encounter_entity', id: 'wolf_1' }, 'hit_points')
  ).toMatchObject({ currentValue: 9, maxValue: 11 });
});
```

```ts
it('applies effects to encounter entities through the shared subject seam', () => {
  const result = service.applyEffect({
    subject: { kind: 'encounter_entity', id: 'wolf_1' },
    effectId: 'poisoned',
    reasonCode: 'trap_triggered'
  });

  expect(result.subject).toEqual({ kind: 'encounter_entity', id: 'wolf_1' });
});
```

- [ ] **Step 2: Run the subject-aware state tests and verify they fail**

Run: `./node_modules/.bin/vitest run tests/character-state/resource-state-service.test.ts tests/character-state/effect-state-service.test.ts`

Expected: FAIL with missing subject-aware repo methods and input-shape mismatches.

- [ ] **Step 3: Add the migration and subject-aware repositories**

```sql
-- src/db/migrations/0017_runtime_subjects_owned_collections_and_entities.sql
CREATE TABLE runtime_subject_resource_states (
  subject_kind TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  current_value INTEGER NOT NULL,
  max_value INTEGER NOT NULL,
  visibility TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (subject_kind, subject_id, resource_id)
);

INSERT INTO runtime_subject_resource_states (
  subject_kind,
  subject_id,
  resource_id,
  current_value,
  max_value,
  visibility,
  created_at,
  updated_at
)
SELECT 'character', character_id, resource_id, current_value, max_value, visibility, created_at, updated_at
FROM character_resource_states;

CREATE TABLE runtime_subject_effect_states (
  id TEXT PRIMARY KEY,
  subject_kind TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  effect_id TEXT NOT NULL,
  status TEXT NOT NULL,
  visibility TEXT NOT NULL,
  exclusive_slot_key TEXT,
  duration_json TEXT NOT NULL,
  state_json TEXT NOT NULL,
  applied_at TEXT NOT NULL,
  ended_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO runtime_subject_effect_states (
  id,
  subject_kind,
  subject_id,
  effect_id,
  status,
  visibility,
  exclusive_slot_key,
  duration_json,
  state_json,
  applied_at,
  ended_at,
  created_at,
  updated_at
)
SELECT id, 'character', character_id, effect_id, status, visibility, exclusive_slot_key, duration_json, state_json, applied_at, ended_at, created_at, updated_at
FROM character_effect_states;
```

```ts
// src/db/repositories/runtime-subject-resource-repository.ts
export type RuntimeSubjectResourceStateRow = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  currentValue: number;
  maxValue: number;
  visibility: Visibility;
  createdAt: string;
  updatedAt: string;
};
```

- [ ] **Step 4: Update resource, effect, recovery, and projection services to use explicit subjects**

```ts
// src/character-state/resource-state-service.ts
type SubjectResourceMutationInput = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  amount: number;
  reasonCode: string;
};

resourceRepo.get(input.subject, input.resourceId);
```

```ts
// src/character-state/projection-service.ts
reconcileCharacterState(inputValue) {
  const characterSubject = { kind: 'character', id: inputValue.character.id } as const;

  const existingResources = buildResourceMap(
    input.resourceRepo.listBySubject(characterSubject)
  );
}
```

```ts
// src/character-state/effect-state-service.ts
applyEffect({ subject, effectId, reasonCode, state }) {
  const active = effectRepo.listActiveBySubject(subject);
  // preserve existing exclusivity behavior, but keyed by explicit subject
}
```

- [ ] **Step 5: Run the subject-aware state tests and commit**

Run: `./node_modules/.bin/vitest run tests/character-state/resource-state-service.test.ts tests/character-state/effect-state-service.test.ts tests/db/game-db.test.ts`

Expected: PASS

```bash
git add src/db/migrations/0017_runtime_subjects_owned_collections_and_entities.sql src/db/repositories/runtime-subject-resource-repository.ts src/db/repositories/runtime-subject-effect-repository.ts src/character-state/projection-service.ts src/character-state/resource-state-service.ts src/character-state/effect-state-service.ts src/character-state/recovery-service.ts tests/character-state/resource-state-service.test.ts tests/character-state/effect-state-service.test.ts
git commit -m "feat: make runtime state subject-aware"
```

## Task 3: Add Runtime-Owned Item And Prepared-Power Collections

**Files:**
- Create: `src/owned-runtime-collections/types.ts`
- Create: `src/owned-runtime-collections/service.ts`
- Create: `src/db/repositories/owned-item-repository.ts`
- Create: `src/db/repositories/prepared-power-repository.ts`
- Test: `tests/owned-runtime-collections/service.test.ts`
- Modify: `src/engine/tool-registry.ts`
- Modify: `src/engine/runtime-tool-adapter.ts`
- Modify: `src/mcp/server.ts`
- Test: `tests/engine/tool-registry.test.ts`
- Test: `tests/mcp/server.test.ts`

- [ ] **Step 1: Write failing tests for canonical item instances, prepared powers, and direct GM-facing reads**

```ts
it('stores equip state on the canonical item instance row', () => {
  service.grantItem({
    owner: { kind: 'character', id: 'pc_1' },
    itemRef: { kind: 'item', id: 'chain_mail' },
    quantity: 1
  });

  service.setItemLocation({
    itemInstanceId: 'item_1',
    location: 'equipped',
    assignmentKey: 'armor'
  });

  expect(service.listOwnedItems({ kind: 'character', id: 'pc_1' })[0]).toMatchObject({
    location: 'equipped',
    assignmentKey: 'armor'
  });
});
```

```ts
it('separates granted access from canonical prepared state', () => {
  const view = service.listPowerState({ kind: 'character', id: 'pc_1' });

  expect(view.granted.map((entry) => entry.powerRef.id)).toEqual(['bless', 'cure_wounds']);
  expect(view.prepared.map((entry) => entry.powerRef.id)).toEqual([]);

  service.preparePower({
    owner: { kind: 'character', id: 'pc_1' },
    powerRef: { kind: 'spell', id: 'bless' }
  });

  expect(service.listPowerState({ kind: 'character', id: 'pc_1' }).prepared).toHaveLength(1);
});
```

- [ ] **Step 2: Run the new collection tests and verify they fail**

Run: `./node_modules/.bin/vitest run tests/owned-runtime-collections/service.test.ts tests/engine/tool-registry.test.ts tests/mcp/server.test.ts`

Expected: FAIL with missing repository and service imports and unknown tool names.

- [ ] **Step 3: Add the owned collection repositories and service**

```ts
// src/owned-runtime-collections/types.ts
export type OwnedItemInstance = {
  id: string;
  owner: RuntimeSubjectRef;
  itemRef: PackScopedRef;
  quantity: number;
  location: 'carried' | 'equipped' | 'assigned';
  assignmentKey?: string;
  moduleState: Record<string, unknown>;
};

export type PreparedPowerState = {
  owner: RuntimeSubjectRef;
  powerRef: PackScopedRef;
  preparedAt: string;
};
```

```ts
// src/owned-runtime-collections/service.ts
function assertPhase1Owner(owner: RuntimeSubjectRef) {
  if (owner.kind !== 'character') {
    throw new Error('Phase 1 owned runtime collections only support character owners');
  }
}

grantItem(input) {
  assertPhase1Owner(input.owner);
  return ownedItems.create({
    owner: input.owner,
    itemRef: input.itemRef,
    quantity: input.quantity,
    location: 'carried',
    moduleState: {}
  });
}
```

- [ ] **Step 4: Add tool-registry, runtime-adapter, and MCP handlers for direct collection reads and mutations**

```ts
// src/engine/tool-registry.ts
export type ListOwnedItemsToolInput = {
  owner: RuntimeSubjectRef;
};

export type PreparePowerToolInput = {
  owner: RuntimeSubjectRef;
  powerRef: { kind: string; id: string };
};
```

```ts
// src/mcp/server.ts
server.registerTool(
  'list_owned_items',
  {
    description: 'List canonical owned item instances for one runtime subject.',
    inputSchema: { owner: runtimeSubjectRefSchema },
    outputSchema: { items: z.array(ownedItemInstanceSchema) }
  },
  async ({ owner }) => buildReply({ items: await registry.execute('list_owned_items', { owner }) })
);
```

- [ ] **Step 5: Run the collection tests and commit**

Run: `./node_modules/.bin/vitest run tests/owned-runtime-collections/service.test.ts tests/engine/tool-registry.test.ts tests/mcp/server.test.ts`

Expected: PASS

```bash
git add src/owned-runtime-collections/types.ts src/owned-runtime-collections/service.ts src/db/repositories/owned-item-repository.ts src/db/repositories/prepared-power-repository.ts src/engine/tool-registry.ts src/engine/runtime-tool-adapter.ts src/mcp/server.ts tests/owned-runtime-collections/service.test.ts tests/engine/tool-registry.test.ts tests/mcp/server.test.ts
git commit -m "feat: add owned item and prepared power runtime collections"
```

## Task 4: Revalidate Collections On Character Reload And Refresh Mechanics Projections

**Files:**
- Modify: `src/characters/service.ts`
- Modify: `src/owned-runtime-collections/service.ts`
- Modify: `src/character-state/projection-service.ts`
- Test: `tests/characters/service.test.ts`
- Test: `tests/owned-runtime-collections/service.test.ts`

- [ ] **Step 1: Write failing reload tests for preserved rows with legality revalidation**

```ts
it('demotes illegal equipped items to carried on reload', () => {
  seedEquippedArmorWithoutProficiency();

  const result = characterService.reloadCharacter({
    campaignId: 'camp_1',
    characterId: 'pc_1'
  });

  expect(ownedCollections.listOwnedItems({ kind: 'character', id: 'pc_1' })[0]).toMatchObject({
    location: 'carried'
  });
  expect(result.collectionReconciliation.illegalAssignments).toEqual(['armor']);
});
```

```ts
it('removes prepared powers that are no longer granted after reload', () => {
  seedPreparedSpell('bless');
  removeGrantedSpellFromReloadedSheet();

  const result = characterService.reloadCharacter({
    campaignId: 'camp_1',
    characterId: 'pc_1'
  });

  expect(result.collectionReconciliation.removedPreparedPowers).toEqual(['bless']);
});
```

- [ ] **Step 2: Run the reload tests and verify they fail**

Run: `./node_modules/.bin/vitest run tests/characters/service.test.ts tests/owned-runtime-collections/service.test.ts`

Expected: FAIL because reload returns no collection reconciliation and does not revalidate collection state.

- [ ] **Step 3: Add legality revalidation helpers to the collection service**

```ts
// src/owned-runtime-collections/service.ts
reconcileCharacterCollections(input: {
  owner: { kind: 'character'; id: string };
  grantedPowerRefs: PackScopedRef[];
  isItemAssignmentLegal: (item: OwnedItemInstance) => boolean;
  isPreparationLegal: (powerRef: PackScopedRef) => boolean;
}) {
  const granted = new Set(input.grantedPowerRefs.map((ref) => `${ref.kind}:${ref.id}`));

  for (const item of ownedItems.listByOwner(input.owner)) {
    if (item.location !== 'carried' && !input.isItemAssignmentLegal(item)) {
      ownedItems.updateLocation({ id: item.id, location: 'carried', assignmentKey: null });
    }
  }

  for (const prepared of preparedPowers.listByOwner(input.owner)) {
    const key = `${prepared.powerRef.kind}:${prepared.powerRef.id}`;
    if (!granted.has(key) || !input.isPreparationLegal(prepared.powerRef)) {
      preparedPowers.delete(input.owner, prepared.powerRef);
    }
  }
}
```

- [ ] **Step 4: Call legality revalidation from character reload and trigger projection refresh afterward**

```ts
// src/characters/service.ts
const collectionReconciliation = options.ownedRuntimeCollections?.reconcileCharacterCollections({
  owner: { kind: 'character', id: nextRecord.id },
  grantedPowerRefs: options.ownedRuntimeCollections.listGrantedPowerRefs(nextRecord.id),
  isItemAssignmentLegal: (item) => options.ownedRuntimeCollectionsLookup.isItemAssignmentLegal({
    character: nextRecord,
    item
  }),
  isPreparationLegal: (powerRef) => options.ownedRuntimeCollectionsLookup.isPreparationLegal({
    character: nextRecord,
    powerRef
  })
});

const reconciliation = options.projectionService.reconcileCharacterState({
  character: nextRecord,
  trigger: 'reloaded'
});
```

- [ ] **Step 5: Run the reload tests and commit**

Run: `./node_modules/.bin/vitest run tests/characters/service.test.ts tests/owned-runtime-collections/service.test.ts`

Expected: PASS

```bash
git add src/characters/service.ts src/owned-runtime-collections/service.ts src/character-state/projection-service.ts tests/characters/service.test.ts tests/owned-runtime-collections/service.test.ts
git commit -m "feat: revalidate owned collections on character reload"
```

## Task 5: Add Encounter Entity Instantiation And Deterministic Removal

**Files:**
- Create: `src/entity-instantiation/types.ts`
- Create: `src/entity-instantiation/service.ts`
- Create: `src/db/repositories/encounter-entity-repository.ts`
- Modify: `src/cadence/types.ts`
- Modify: `src/engine/runtime-tool-adapter.ts`
- Modify: `src/engine/tool-registry.ts`
- Modify: `src/mcp/server.ts`
- Test: `tests/entity-instantiation/service.test.ts`
- Test: `tests/cadence/command-schema.test.ts`
- Test: `tests/engine/tool-registry.test.ts`

- [ ] **Step 1: Write failing tests for spawn, summary projection, and deterministic despawn cleanup**

```ts
it('instantiates a creature blueprint into an encounter entity with stable source linkage', () => {
  const result = service.instantiate({
    encounterId: 'enc_1',
    blueprintRef: { kind: 'creature', id: 'wolf' },
    displayNameOverride: 'Hungry Wolf'
  });

  expect(result.entity).toMatchObject({
    encounterId: 'enc_1',
    blueprintRef: { kind: 'creature', id: 'wolf' },
    displayName: 'Hungry Wolf',
    status: 'active'
  });
});
```

```ts
it('removes encounter membership and subject-scoped state on despawn', () => {
  seedSpawnedWolfInCombat();

  const result = service.remove({ entityId: 'wolf_1', reasonCode: 'fled' });

  expect(result.removedCombatantIds).toEqual(['wolf_1']);
  expect(resourceRepo.listBySubject({ kind: 'encounter_entity', id: 'wolf_1' })).toEqual([]);
  expect(effectRepo.listActiveBySubject({ kind: 'encounter_entity', id: 'wolf_1' })).toEqual([]);
});
```

- [ ] **Step 2: Run the entity tests and verify they fail**

Run: `./node_modules/.bin/vitest run tests/entity-instantiation/service.test.ts tests/cadence/command-schema.test.ts tests/engine/tool-registry.test.ts`

Expected: FAIL with missing entity repository and service implementations.

- [ ] **Step 3: Add the encounter-entity repository and instantiation service**

```ts
// src/entity-instantiation/types.ts
export type InstantiatedEncounterEntity = {
  id: string;
  encounterId: string;
  blueprintRef: EntityBlueprintRef;
  displayName: string;
  summary: string[];
  sideKey?: string;
  moduleState: Record<string, unknown>;
  status: 'active' | 'removed';
};
```

```ts
// src/entity-instantiation/service.ts
instantiate(input) {
  const entity = entities.create({
    encounterId: input.encounterId,
    blueprintRef: input.blueprintRef,
    displayName: input.displayNameOverride ?? blueprint.name,
    summary: blueprint.summary,
    sideKey: input.sideKey,
    moduleState: blueprint.moduleState,
    status: 'active'
  });

  input.seedSubjectState({ kind: 'encounter_entity', id: entity.id }, blueprint);

  return { entity };
}
```

- [ ] **Step 4: Implement deterministic despawn cleanup and tool surfaces**

```ts
// src/entity-instantiation/service.ts
remove(input) {
  const subject = { kind: 'encounter_entity', id: input.entityId } as const;
  const removedCombatantIds = input.removeCombatantsForSubject(subject);

  input.clearResources(subject);
  input.clearEffects(subject);
  entities.markRemoved(input.entityId);

  return {
    entityId: input.entityId,
    removedCombatantIds
  };
}
```

```ts
// src/engine/tool-registry.ts
export type InstantiateEncounterEntityToolInput = {
  encounterId: string;
  blueprintRef: { kind: string; id: string };
  displayNameOverride?: string;
  sideKey?: string;
};

export type RemoveEncounterEntityToolInput = {
  entityId: string;
  reasonCode: string;
};
```

- [ ] **Step 5: Run the entity tests and commit**

Run: `./node_modules/.bin/vitest run tests/entity-instantiation/service.test.ts tests/cadence/command-schema.test.ts tests/engine/tool-registry.test.ts`

Expected: PASS

```bash
git add src/entity-instantiation/types.ts src/entity-instantiation/service.ts src/db/repositories/encounter-entity-repository.ts src/cadence/types.ts src/engine/runtime-tool-adapter.ts src/engine/tool-registry.ts src/mcp/server.ts tests/entity-instantiation/service.test.ts tests/cadence/command-schema.test.ts tests/engine/tool-registry.test.ts
git commit -m "feat: add encounter entity instantiation runtime"
```

## Task 6: Wire Bootstrap, Registry, And End-To-End Runtime Coverage

**Files:**
- Modify: `src/engine/persistent-tool-registry.ts`
- Modify: `src/engine/runtime-tool-adapter.ts`
- Modify: `src/mcp/server.ts`
- Test: `tests/engine/persistent-tool-registry.test.ts`
- Test: `tests/mcp/server.test.ts`
- Test: `tests/app/live-session.test.ts`

- [ ] **Step 1: Write failing integration tests for the Cleric-first runtime proof**

```ts
it('supports item equip refresh, power preparation, and spawned creature targeting in one session', async () => {
  const registry = createPersistentToolRegistry(seedOptions());

  await registry.execute('set_item_location', {
    itemInstanceId: 'armor_1',
    location: 'equipped',
    assignmentKey: 'armor'
  });

  await registry.execute('prepare_power', {
    owner: { kind: 'character', id: 'cleric_1' },
    powerRef: { kind: 'spell', id: 'bless' }
  });

  await registry.execute('instantiate_encounter_entity', {
    encounterId: 'enc_1',
    blueprintRef: { kind: 'creature', id: 'wolf' }
  });

  const result = await registry.execute('resolve_attack', {
    profileId: 'weapon_attack',
    actorSubject: { kind: 'character', id: 'fighter_1' },
    opponentSubject: { kind: 'encounter_entity', id: 'wolf_1' },
    actor: { source: 'rolled', seed: 11 }
  });

  expect(result.kind).toBe('attack');
});
```

```ts
it('removes encounter subject state when an entity is despawned', async () => {
  const registry = createPersistentToolRegistry(seedOptions());
  await registry.execute('remove_encounter_entity', {
    entityId: 'wolf_1',
    reasonCode: 'fled'
  });

  const state = await registry.execute('get_runtime_subject_state', {
    subject: { kind: 'encounter_entity', id: 'wolf_1' }
  });

  expect(state.resources).toEqual([]);
  expect(state.effects).toEqual([]);
});
```

- [ ] **Step 2: Run the integration tests and verify they fail**

Run: `./node_modules/.bin/vitest run tests/engine/persistent-tool-registry.test.ts tests/mcp/server.test.ts tests/app/live-session.test.ts`

Expected: FAIL with unknown registry handlers and missing integration wiring.

- [ ] **Step 3: Instantiate the new repositories and services in the persistent registry**

```ts
// src/engine/persistent-tool-registry.ts
const subjectResources = createRuntimeSubjectResourceRepository(db);
const subjectEffects = createRuntimeSubjectEffectRepository(db);
const ownedItems = createOwnedItemRepository(db);
const preparedPowers = createPreparedPowerRepository(db);
const encounterEntities = createEncounterEntityRepository(db);

const ownedRuntimeCollections = createOwnedRuntimeCollectionsService({
  ownedItems,
  preparedPowers,
  getGrantedPowerRefs: lookupGrantedPowerRefs,
  now: () => new Date().toISOString()
});

const entityInstantiation = createEntityInstantiationService({
  entities: encounterEntities,
  resourceRepo: subjectResources,
  effectRepo: subjectEffects,
  cadence,
  eventLog
});
```

- [ ] **Step 4: Expose the new handlers through the runtime adapter and MCP server**

```ts
// src/engine/runtime-tool-adapter.ts
async getRuntimeSubjectState({ subject }) {
  return {
    subject,
    resources: input.resourceStateService.listSubjectResources(subject),
    effects: input.effectStateService.listSubjectEffects(subject)
  };
}
```

```ts
// src/mcp/server.ts
server.registerTool(
  'instantiate_encounter_entity',
  {
    description: 'Instantiate a creature blueprint into a light encounter entity.',
    inputSchema: {
      encounterId: z.string().min(1),
      blueprintRef: packScopedRefSchema,
      displayNameOverride: z.string().min(1).optional(),
      sideKey: z.string().min(1).optional()
    },
    outputSchema: {
      entity: instantiatedEncounterEntitySchema
    }
  },
  async (input) => buildReply(await registry.execute('instantiate_encounter_entity', input))
);
```

- [ ] **Step 5: Run the full verification sweep and commit**

Run: `npm run check`

Expected: PASS

Run: `npm test`

Expected: PASS

```bash
git add src/engine/persistent-tool-registry.ts src/engine/runtime-tool-adapter.ts src/mcp/server.ts tests/engine/persistent-tool-registry.test.ts tests/mcp/server.test.ts tests/app/live-session.test.ts
git commit -m "feat: wire runtime inventory powers and creature support"
```
