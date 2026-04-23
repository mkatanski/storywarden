# Inventory, Powers, And Creatures Runtime Support Design

Date: 2026-04-22
Status: Draft for review

## 1. Summary

This spec defines the Phase 1 epic `Inventory, powers, and creatures runtime support`.

The goal is to add the smallest credible generic runtime support needed for the first
real `dnd5e-basic` slice to handle:

- owned items
- granted and prepared spell access for one full caster
- deterministic creature instantiation into live encounter play

The recommended direction is **Approach C**:

- do not force creatures through the full player-character lifecycle
- do not stop to build a broad generic actor runtime
- add thin mechanics-facing contracts beside the current character workflow
- keep the shared runtime identity seam explicit and narrow
- keep canonical owned item state and canonical prepared-power state in
  runtime-owned collections, not in `moduleSheet`
- keep creature instantiation encounter-scoped and light
- reuse the existing mechanics foundations:
  - cadence
  - resolution
  - resources and effects
  - audit

This spec does not design a universal action engine, a Wizard spellbook runtime,
or a broad economy or loot subsystem.

## 2. Goals

### Primary goals

- Preserve the system-agnostic core.
- Preserve the existing player-character lifecycle as a distinct workflow.
- Add the smallest generic contracts needed for:
  - item ownership and equip state
  - granted versus prepared power access
  - creature blueprint instantiation
- Keep D&D-specific legality and semantics in system modules and authored data.
- Keep runtime-owned mutable state out of static compendium records.
- Keep all mutations deterministic and auditable.

### Non-goals

- a broad generic actor platform
- Wizard spellbook semantics
- known-spell classes
- attunement
- charges
- containers
- coins or economy
- a universal spell or action scripting engine
- persistent non-encounter creature lifecycle
- forcing all creatures into the player-character import/export/reload workflow

## 3. Current Context

Phase 1 foundations already exist and should remain canonical:

- `rules and compendium access`
- `advancement and derived actor state`
- cadence and progression
- resources, effects, and recovery
- audit and hidden mechanics

The current codebase also shows where this epic must be careful.

What already fits:

- capability families already include `owned_runtime_collections` and
  `entity_instantiation`
- cadence already models light encounter combatants rather than requiring every
  participant to be a full player-character runtime record
- derived access refs already give Phase 1 one credible source for legal or
  granted spell access

What is still coupled too tightly to characters:

- resolution request types still use explicit `*CharacterId` fields
- resource and effect state are still keyed to `character_id`
- the current character service owns:
  - create
  - import
  - export
  - reload
  - library-template semantics

That coupling is exactly why this epic should add a thin explicit bridge rather
than smuggling creatures into existing `characterId` fields.

## 4. Scope And Phase 1 Slice

The first supported proof should be intentionally narrow:

- one martial player character
- one prepared full caster
- spawned creatures in combat
- simple carried and equipped items
- granted plus prepared spell access for one caster model
- resource spending and effect application through existing mechanics services

Recommended caster proof:

- `Cleric-first`

Why:

- it proves legal access plus preparation plus slot spending
- it avoids immediate `Wizard` spellbook and learned-spell complexity

Deferred from this epic:

- Wizard spellbook ownership
- known-spell class behavior
- item-granted spell access
- broader item-state semantics such as attunement and charges
- non-encounter creature lifecycle

## 5. Approaches Considered

### 5.1 Approach A: Reuse `runtime_characters` for everything

Shape:

- creatures become special runtime characters
- items and prepared powers hang off character-specific identity
- mechanics continue to use `characterId` and character-shaped rows

Pros:

- lowest short-term implementation cost
- reuses many existing tables and services

Cons:

- collapses the creature model back into the player-character lifecycle
- makes `characterId` semantically ambiguous
- distorts the external contract into "every creature is a character"
- encourages inventory and power state to become hidden character-sheet behavior

Result:

Not recommended.

### 5.2 Approach B: Build a broad generic actor runtime first

Shape:

- introduce a large actor abstraction before implementing the Phase 1 slice
- move characters, creatures, and later entities onto one broad runtime model

Pros:

- potentially cleaner long-term abstraction
- one model for all mechanics subjects

Cons:

- too large for this Phase 1 epic
- high risk of reopening stable platform foundations
- likely to generalize beyond what the first D&D slice actually proves

Result:

Not recommended for Phase 1.

### 5.3 Approach C: Add a thin mechanics-facing bridge beside characters

Shape:

- keep the player-character lifecycle intact
- introduce one explicit narrow runtime subject ref for:
  - PCs
  - instantiated encounter entities
- add runtime-owned item and prepared-power collections
- add encounter-scoped creature instantiation
- adapt cadence, resolution, resources, effects, and audit to use the explicit
  bridge where shared mechanics hooks are needed

Pros:

- preserves the current character architecture
- preserves the light creature model
- avoids broad actor overreach
- gives Phase 1 the minimum reusable runtime contracts it needs

Cons:

- still requires explicit migration away from character-only mechanics seams
- some internal reuse may remain character-shaped behind the new contract

### Recommendation

Choose **Approach C**.

It is the smallest design that preserves the intended product boundary:

- creatures are not forced through the player-character lifecycle
- the platform does not pause for a generic actor rewrite
- shared mechanics hooks remain explicit and auditable

## 6. Design Rules

### 6.1 Keep the shared subject seam explicit and narrow

Phase 1 needs one mechanics-facing identity bridge only:

```ts
type RuntimeSubjectRef =
  | { kind: 'character'; id: string }
  | { kind: 'encounter_entity'; id: string };
```

This seam exists only to let shared mechanics surfaces address:

- resolution
- resources
- effects
- owned collections
- cadence
- audit

It must not quietly become a broad "everything is an actor" platform.

### 6.2 Do not overload existing `characterId` semantics

The platform should not create a half-step where:

- some `characterId` fields mean "player character only"
- and other `characterId` fields mean "player character or creature"

If a mechanic needs the shared subject seam, it must use an explicit
`RuntimeSubjectRef` or an explicit subject-shaped field.

### 6.3 Canonical mutable item and prepared-power state belongs in runtime-owned collections

Canonical live item and prepared-power state should not live in:

- authored compendium records
- canonical `moduleSheet`
- derived outputs

Those states are live mutable runtime facts and should be owned by dedicated
runtime collections.

### 6.4 Direct GM-facing reads come from owned collections

GM-facing inventory and power state should read from owned collections directly,
joined with pack-scoped compendium summaries as needed.

Projection refresh exists only for mechanics-facing totals consumed through
existing seams such as:

- resolution numeric pointers
- resource ceilings or maxima

### 6.5 Projection refresh is for mechanics compatibility, not for all reads

Equip or prepare changes may trigger recompute of mechanics-facing projections.

That does **not** mean:

- GM inventory views should read from derived projections
- prepared-state UX should read from derived projections
- owned collections should become secondary copies of projection state

### 6.6 Reload preserves rows, then revalidates legality

Character reload should preserve owned collection rows across YAML reload, but
not blindly.

Reload must trigger deterministic revalidation against:

- the new validated sheet
- current granted access
- module-owned legality rules

Expected outcomes:

- illegal equip or assignment state is normalized
- invalid prepared powers are removed
- surviving rows remain canonical

### 6.7 Encounter entities stay light and encounter-scoped

Instantiated creatures should be live runtime entities scoped to an
encounter/session context.

They must support:

- cadence participation
- targeting and resolution
- live resources and effects where needed
- stable source linkage
- GM summaries
- auditable mutations

They should not inherit by default:

- character creation
- character import/export
- YAML reload
- advancement/progression workflow

### 6.8 Opaque payloads stay opaque and minimal

Phase 1 may allow module-owned opaque payloads for:

- owned item instance local state
- instantiated encounter entity local mechanics state

But generic runtime code must not semantically inspect those payloads for
business logic.

If generic code needs to read a field semantically, that field belongs in a
real platform contract instead of an opaque blob.

### 6.9 Despawn must define deterministic cleanup

Removal of an `encounter_entity` must deterministically clean up:

- encounter membership
- live resource state seeded for that entity
- live effect state seeded for that entity

while preserving auditability of:

- the original spawn
- follow-on mutations
- the removal itself

## 7. Concrete Ownership Split

## 7.1 `owned_runtime_collections`

Core owns:

- the narrow `RuntimeSubjectRef`
- canonical owned item instance storage
- canonical prepared-power storage
- deterministic mutation services for:
  - grant or revoke item ownership
  - change item quantity
  - equip, unequip, assign, unassign
  - prepare, unprepare
- direct GM-facing read surfaces for item and prepared-power state
- reconciliation and legality revalidation hooks on character reload
- audit events for mutations and reconciliation outcomes

System modules own:

- what refs count as items or powers
- legal assignment keys
- equip legality
- preparation legality
- preparation-cap or eligibility rules
- which collection changes require mechanics projection refresh
- D&D-specific semantics such as:
  - armor equip meaning
  - focus assignment
  - Cleric preparation legality

Authored data owns:

- actual item, spell, and feature records
- relationship metadata for legal access
- summaries, tags, text, and source attribution

## 7.2 `entity_instantiation`

Core owns:

- canonical encounter-entity storage
- deterministic spawn and despawn
- stable blueprint linkage
- GM-facing summary projection
- shared mechanics subject resolution into:
  - cadence
  - resolution
  - resources and effects
  - audit
- deterministic cleanup on removal

System modules own:

- which blueprint refs are instantiable
- how a blueprint seeds light runtime state
- which resources and effects are initialized
- how summary fields are projected
- D&D-specific creature interpretation

Authored data owns:

- actual creature records
- source stat-block content
- tags, summaries, and source attribution

## 8. Minimum Phase 1 State Shapes

These are the recommended minimum external contracts for Phase 1.

### 8.1 Shared subject seam

```ts
type RuntimeSubjectRef =
  | { kind: 'character'; id: string }
  | { kind: 'encounter_entity'; id: string };
```

Rules:

- this union is intentionally narrow
- `encounter_entity.id` is the sole canonical runtime identity for spawned
  creatures
- any subject ref pointing at an encounter entity uses that same id

### 8.2 Owned item instances

Use one canonical item-instance row for identity plus current placement state.

```ts
type OwnedItemInstance = {
  id: string;
  owner: RuntimeSubjectRef;
  itemRef: PackScopedRef;
  quantity: number;
  location: 'carried' | 'equipped' | 'assigned';
  assignmentKey?: string;
  moduleState: Record<string, unknown>;
};
```

Rules:

- `owner` is canonical on the item instance row; Phase 1 should not create a
  second independent owner record for assignment state
- `location` plus `assignmentKey` is the canonical equip/assignment state
- `moduleState` is optional-by-use and opaque-by-contract
- generic runtime code must not semantically inspect `moduleState`
- Phase 1 collection ownership should be limited to `character` owners even
  though the shared subject seam is broader

### 8.3 Granted versus prepared power access

Granted access and prepared state are intentionally separate.

```ts
type GrantedPowerAccessView = {
  owner: RuntimeSubjectRef;
  powerRef: PackScopedRef;
  source: 'phase1_derived_access';
};

type PreparedPowerState = {
  owner: RuntimeSubjectRef;
  powerRef: PackScopedRef;
  preparedAt: string;
};
```

Rules:

- `GrantedPowerAccessView` is a read model, not a second canonical store
- for the Cleric-first Phase 1 slice, granted access may resolve from derived
  access outputs
- the spec does **not** freeze derived outputs as the permanent universal source
  of granted access for all later systems
- `PreparedPowerState` is canonical live runtime state
- prepared state must be validated against currently granted access and module
  legality rules

### 8.4 Instantiated encounter entities

```ts
type InstantiatedEncounterEntity = {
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

Rules:

- `id` is the sole canonical runtime identity
- Phase 1 should not duplicate that identity into a second canonical `subject`
  field
- `blueprintRef` provides stable linkage back to the authored creature record
- `moduleState` is module-owned and opaque by contract
- generic runtime code must not semantically inspect `moduleState`
- if an implementation needs extra caches for internal mechanics compatibility,
  those caches are internal implementation details rather than Phase 1 external
  contract

## 9. Integration Rules

### 9.1 Subject-aware mechanics seams

Phase 1 should migrate shared mechanics surfaces to explicit subject refs where
they currently assume characters only.

This includes at minimum:

- resolution request identities
- resource and effect state ownership
- cadence combatant linkage
- audit payloads for subject-scoped state changes

### 9.2 Mechanics compatibility path

Equip or prepare changes that affect mechanics-facing totals should trigger a
projection refresh for the existing compatibility seams.

Examples:

- armor equipped changes AC-related projected totals
- focus or equipment assignment changes attack or casting totals when the module
  uses that rule

### 9.3 Direct inventory and power reads

GM inventory and power views should read from:

- owned item instances
- prepared power rows
- granted access view

and join those to compendium summaries directly.

They should not reconstruct those views indirectly from derived projections.

### 9.4 Internal reuse is allowed, but not contract-shaping

If implementation wants to reuse actor-shaped storage or helper functions
internally, that is acceptable.

But the external Phase 1 contract must remain:

- explicit narrow subject seam
- runtime-owned collection state
- light encounter entity

not:

- "every creature is a character"
- "the platform now has a generic actor runtime"

## 10. Character Reload And Revalidation

Character reload should follow this rule:

1. validate and persist the new sheet
2. refresh any derived access views needed for legality checks
3. preserve owned collection rows where identity remains valid
4. revalidate equip or assignment legality
5. revalidate prepared-power legality against current granted access
6. normalize or remove illegal runtime state
7. trigger mechanics projection refresh where needed
8. append auditable reconciliation events

Recommended normalization outcomes:

- illegal equipped or assigned items fall back to `carried`
- invalid prepared powers are removed
- rows pointing at refs no longer valid in the active pack should fail loudly or
  be explicitly reconciled according to the owning service contract

This keeps owned collections durable while still respecting the new canonical
sheet and the new granted-access state.

## 11. Spawn And Despawn Lifecycle

### 11.1 Spawn

Deterministic instantiation should:

1. validate the blueprint ref inside the active pack
2. create one encounter-scoped runtime entity
3. seed any live resource or effect state required by the module
4. expose a stable subject id for cadence and resolution
5. project GM-facing summary data
6. append auditable spawn events

### 11.2 Despawn / removal

Despawn must deterministically:

1. remove or retire encounter membership for the entity
2. remove or retire its live resource state
3. remove or retire its live effect state
4. mark the encounter entity itself as removed
5. preserve audit records for:
   - the spawn
   - subsequent mutations
   - the removal

Phase 1 should not silently orphan:

- combatant rows
- resource rows
- effect rows

for removed encounter entities.

## 12. First `dnd5e-basic` Proof

The runtime epic should be judged against this minimal proof:

- one martial PC
- one Cleric-style prepared full caster PC
- carried and equipped item state for PCs
- granted spell access from current Phase 1 derived-access output
- canonical prepared-spell runtime state
- existing resource spend paths for spell-slot-like resources
- deterministic creature blueprint instantiation into encounter play
- spawned creature participation in cadence, targeting, and resolution
- auditable runtime mutations after spawn

## 13. Short List Of Plan-Changing Risks

These risks are strong enough to justify revising the implementation plan
before coding.

1. The current projection pipeline cannot accept equip or prepare changes
   cleanly enough to refresh mechanics-facing totals without a larger redesign.
2. The current `characterId` coupling across resolution, resources, effects, or
   audit is broader than expected and cannot be replaced with an explicit
   subject seam incrementally.
3. The Cleric-first granted-access view cannot be resolved deterministically
   enough from current Phase 1 derived outputs plus module-owned legality
   lookups.
4. Creature spawn requires semantically richer generic payload inspection than
   the light encounter-entity contract allows.
5. Reload reconciliation cannot deterministically preserve item identity while
   revalidating equip and prepared-power legality.

## 14. Result

If Phase 1 follows this design:

- the platform keeps the current player-character workflow intact
- the platform avoids a premature broad actor runtime
- item and prepared-power state become proper runtime-owned mechanics facts
- creatures remain light instantiated encounter entities
- cadence, resolution, resources, effects, and audit share one explicit narrow
  mechanics-facing subject seam
- D&D-specific semantics remain in system modules and authored data

That is the intended outcome of this epic.
