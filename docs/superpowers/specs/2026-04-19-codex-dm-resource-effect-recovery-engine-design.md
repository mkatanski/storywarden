# Codex DM Resource, Effect, And Recovery Engine Design

Date: 2026-04-19
Status: Draft approved in conversation, written for review

## 1. Summary

This spec defines `Epic 4: Resource, Effect, And Recovery Engine`.

The goal is to add a generic platform layer for:

- first-class live resources with `current/max` semantics
- first-class live effects and conditions
- durations and expiry
- concentration-style exclusive effect slots
- rest and recovery hooks
- recovery rules with explicit time requirements

The approved direction is:

- keep `moduleSheet` as the canonical source for static character build and configuration data
- move mutable live resources and effects into dedicated runtime tables
- drive mechanics from module-owned resource, effect, and recovery definitions
- keep all live mutations inside deterministic services and MCP tools
- keep auditability durable through structured events and explanation seams
- define a clean seam for Epic 5 to supply authoritative time and combat progression later without redesigning Epic 4 storage

This is platform work. It does not implement D&D content, combat, or a world clock.

## 2. Context And Drift

The current platform already has more completed readiness work than `docs/platform-readiness-epics.md` reports.

As of `main@e922983` and the newer specs already written in this repo:

- Epic 1 character runtime is in
- Epic 2 resolution engine is in
- Epic 3 advantage, passive, and auto-resolution semantics are in
- the table-policy and audit work tracked separately is also in

`docs/platform-readiness-epics.md` still describes only Epic 0 as done. That document should be treated as partially stale during Epic 4 planning rather than as the exact current implementation record.

The relevant current-state gap is narrower:

- resources still exist only as opaque nested data inside `runtime_characters.module_sheet_json`
- effects and conditions have no runtime model at all
- `schema/resources.yaml` and `schema/effects.yaml` are loaded only as existence checks
- `character.mappings.resourcePaths` exists but is currently unused
- there is no deterministic mutation surface for live character resources or effects
- there is no generic duration, exclusivity, or recovery contract

## 3. Goals

### Primary goals

- Add first-class persistent runtime state for live resources and effects.
- Keep the platform system-agnostic.
- Preserve the separation between static character build data and mutable live state.
- Make live mutations deterministic, auditable, and scoped to the active campaign and module version.
- Let module-owned data define mechanics wherever possible.
- Define a clean Epic 5 seam for time and combat progression without implementing Epic 5 here.

### Non-goals

- Implementing D&D spell slots, exhaustion, rests, or concentration as hardcoded core concepts
- Designing the full combat, initiative, round, or travel-time engine
- Replacing the event log with an event-sourced state model
- Designing the final module-authoring UX for all future mechanics
- Adding a generic "patch character state" escape hatch
- Implementing a full declarative action DSL

## 4. Core Decisions

### 4.1 Live mutable state moves out of `moduleSheet`

`moduleSheet` remains the canonical source for:

- character identity
- static build choices
- authored configuration
- module-owned fields that should survive export and reload exactly

It is not the source of truth for live attrition and ongoing status.

Live mutable state moves into dedicated runtime tables for:

- resource state
- effect state

This keeps attrition, expiry, and future combat-time interactions out of static character YAML.

### 4.2 Module definitions drive mechanics, not hardcoded core enums

The core platform should understand generic concepts only:

- resource ids
- effect ids
- recovery ids
- exclusive slot keys
- duration kinds
- visibility

The module defines:

- which resources exist
- how resource maxima are derived
- which effects exist
- whether an effect occupies an exclusive slot
- which recoveries exist
- what each recovery requires and changes

### 4.3 Runtime tables are authoritative, but projection is module-driven

Epic 4 uses a projection model:

- static character data comes from the validated runtime character record
- module definitions describe which live runtime rows should exist
- deterministic projection services seed and reconcile runtime rows

This is a state-table design, not an append-only ledger design.

### 4.4 Character YAML reload is reconciliation, not refill

Reloading character YAML updates static character data and then reconciles runtime state.

Reload does not:

- refill resources
- clear active effects
- silently delete orphaned live state

Reload must preserve valid live runtime state and fail when reconciliation would be unsafe.

### 4.5 Epic 4 owns expiry logic, not authoritative time

Epic 4 stores duration contracts and can evaluate expiry when given explicit progression context.

Epic 4 does not make any current field such as `scene.round` or wall-clock time authoritative for live effect expiry.

Epic 5 will later become the authoritative source of progression context for combat and time.

### 4.6 Recovery rules are mechanics, not campaign policy

Recovery semantics belong with module-defined mechanics data, not campaign-owned table-style policy.

Campaign policy may later influence narrative framing around recovery, but not the formal requirements or resulting state changes.

## 5. Storage Model

### 5.1 Existing static character storage remains

`runtime_characters` stays in place and remains the persisted static envelope:

- module identity and version
- static validated `moduleSheet`
- `derivedCache`
- import metadata

Epic 4 does not broaden `runtime_characters` into a live state bucket.

### 5.2 New `character_resource_states` table

Recommended shape:

```ts
type CharacterResourceState = {
  characterId: string;
  resourceId: string;
  currentValue: number;
  maxValue: number;
  visibility: 'public' | 'gm_hidden' | 'owner_audit' | 'reveal_later';
  createdAt: string;
  updatedAt: string;
};
```

Required rules:

- one active row per `(characterId, resourceId)`
- `resourceId` is module-defined
- `currentValue` and `maxValue` are integers
- no live resource state is read from `moduleSheet` during normal play once projection exists

### 5.3 New `character_effect_states` table

Recommended shape:

```ts
type CharacterEffectState = {
  id: string;
  characterId: string;
  effectId: string;
  status: 'active' | 'expired' | 'removed' | 'superseded';
  visibility: 'public' | 'gm_hidden' | 'owner_audit' | 'reveal_later';
  exclusiveSlotKey?: string;
  durationJson: string;
  stateJson: string;
  appliedAt: string;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
};
```

Required rules:

- `effectId` is module-defined
- `exclusiveSlotKey` is nullable and generic
- SQLite should enforce at most one active effect per `(characterId, exclusiveSlotKey)` when the slot key is present
- lifecycle facts such as active vs expired are first-class columns, not inferred from JSON payloads

### 5.4 No dedicated recovery-run table in Epic 4

Epic 4 should keep recovery history in:

- the event log
- optional explanation rows

It should not add a dedicated in-progress rest or time-run table yet.

That would broaden the design into Epic 5 territory.

## 6. Module Contract

### 6.1 Minimal manifest churn

The current manifest already includes:

- `schema.resources`
- `schema.effects`

Epic 4 should keep those paths to avoid reopening the manifest surface unnecessarily.

However, those files stop being inert placeholders. They become real module-owned definition documents consumed by the runtime.

This is slightly awkward naming inherited from pre-Epic 4 scaffolding, but it is the smallest contract change now. A future Epic 9 authoring cleanup can rename or refactor the file layout if needed.

The existing `character.mappings.resourcePaths` field is not the authoritative Epic 4 contract for live runtime resources. It may remain temporarily for compatibility or presentation uses, but projection, mutation, and recovery logic should rely on resource definitions and runtime tables instead.

### 6.2 `schema/resources.yaml`

Recommended top-level document:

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
  - id: short_rest
    requirements:
      minimumElapsed:
        unit: hour
        amount: 1
      interruptionsInvalidate: true
    resourceChanges:
      - resourceId: stamina
        mode: restore_to_max
```

Resource definitions should support:

- stable `id`
- default visibility
- how initial runtime rows are seeded
- how `maxValue` is derived from static character data or constants

Recovery definitions should support:

- stable `id`
- requirements
- resource changes
- effect changes

### 6.3 `schema/effects.yaml`

Recommended top-level document:

```yaml
effects:
  - id: hidden
    visibility: public
    exclusiveSlotKey: focus
    exclusiveBehavior: supersede
    duration:
      kind: step_count
      counter: round
      amount: 10
```

Effect definitions should support:

- stable `id`
- default visibility
- optional `exclusiveSlotKey`
- exclusive-slot conflict behavior
- duration contract

### 6.4 Definition boundaries

These documents define mechanics-facing contracts only.

They do not define:

- narration
- freeform prompt behavior
- combat turn order
- time advancement
- arbitrary scripts

## 7. Projection And Reconciliation

### 7.1 Projection triggers

Add a dedicated projection service that runs on:

- character creation
- library import
- character YAML reload

Its job is to:

- load module definitions
- inspect the validated static character state
- seed missing runtime rows
- recompute derived maxima
- validate live runtime rows against the active definitions

### 7.2 Character YAML reload rules

Reload updates static character data first, then reconciles runtime state in the same transaction.

Approved rules:

- reload preserves `currentValue` when a resource still exists and remains valid
- reload recomputes `maxValue` from the new static character data
- if recomputed `maxValue` drops below `currentValue`, clamp `currentValue` down to the new maximum and emit an auditable event
- if a newly applicable resource appears, create its runtime row using the module-defined initial seeding rule
- if a live resource no longer has a valid matching definition, fail the reload with a clear error
- reload never silently deletes active effects
- if reload would leave an active effect invalid against current module definitions or exclusive-slot constraints, fail the reload and require explicit deterministic cleanup first

### 7.3 Why reload is strict

These rules preserve the intended boundary:

- YAML edits are for static build and configuration
- live attrition stays in runtime tables
- reload cannot become an undocumented refill or cleanse path

## 8. Duration And Expiry Model

### 8.1 Duration kinds

Epic 4 should support a platform-owned duration union:

- `indefinite`
- `elapsed_time`
- `step_count`
- `until_recovery`

Recommended semantics:

- `indefinite`: persists until explicitly removed, invalidated, or superseded
- `elapsed_time`: expires after a module-defined amount and unit
- `step_count`: expires after an explicit counted progression step
- `until_recovery`: expires when a named recovery completes

### 8.2 Runtime storage

`durationJson` should be validated against a strict union, for example:

```ts
type EffectDuration =
  | { kind: 'indefinite' }
  | { kind: 'elapsed_time'; unit: string; remaining: number }
  | { kind: 'step_count'; counter: string; remaining: number }
  | { kind: 'until_recovery'; recoveryId: string };
```

The exact storage format may vary, but it must remain platform-owned and strictly validated.

### 8.3 Expiry evaluation uses explicit progression context

Epic 4 should evaluate expiry only when a deterministic caller supplies explicit progression context such as:

```ts
type ProgressionContext =
  | { kind: 'elapsed_time'; unit: string; amount: number }
  | { kind: 'step_advanced'; counter: string; amount: number }
  | { kind: 'recovery_completed'; recoveryId: string };
```

This lets Epic 5 later become the producer of authoritative time and combat cadence without requiring a new Epic 4 storage model.

## 9. Exclusive Slots

### 9.1 Generic exclusive slots

Epic 4 should support concentration-style exclusivity through a generic `exclusiveSlotKey`.

Examples of slot keys might be:

- `focus`
- `stance`
- `channel`

The core platform must not hardcode any slot names.

### 9.2 Conflict behavior

Effect definitions should support:

- `supersede`
- `reject`

Recommended rules:

- if `reject`, applying a new effect into an occupied slot fails without mutation
- if `supersede`, the currently active effect becomes `superseded` and the new effect becomes `active` in one transaction

The platform should not assume supersede behavior unless the module definition explicitly says so.

## 10. Recovery Model

### 10.1 Recovery stays module-owned

Recoveries are defined by the active module and identified by stable `recoveryId` values.

Epic 4 should not hardcode:

- short rest
- long rest
- ritual recovery
- exhaustion relief

### 10.2 Recovery requirements

Epic 4 minimum requirement scope should stay narrow:

- explicit elapsed-time requirement
- optional interruption invalidation

Recommended shape:

```ts
type RecoveryRequirements = {
  minimumElapsed: {
    unit: string;
    amount: number;
  };
  interruptionsInvalidate?: boolean;
};
```

### 10.3 Recovery effects

A recovery definition may apply:

- resource restores
- resource resets
- effect removals
- effect expiries

All resulting changes must be applied atomically.

### 10.4 Recovery validation input

`apply_recovery` should require explicit context from the caller, including:

- `recoveryId`
- target character
- elapsed amount and unit
- interruption facts

The service validates the requirements and either:

- applies all resulting mutations in one transaction
- or fails with no partial mutation

## 11. Services And Tool Surface

### 11.1 Core services

Recommended services:

- `character-state-projection-service`
- `resource-state-service`
- `effect-state-service`
- `recovery-service`
- `expiry-evaluation-service`

### 11.2 MCP and deterministic tool surface

Recommended Epic 4 tools:

- `get_character_runtime_state`
- `spend_resource`
- `restore_resource`
- `set_resource_value`
- `apply_effect`
- `remove_effect`
- `evaluate_effect_expiry`
- `expire_effects`
- `apply_recovery`

### 11.3 Tool rules

All write tools should:

- be campaign-scoped and module-scoped
- validate ids against module definitions
- run in one transaction
- return structured before/after state
- append structured event log entries

Epic 4 should not add a generic mutable patch tool over runtime state.

## 12. Audit And Event Model

### 12.1 Required event kinds

Recommended event kinds:

- `resource_state_changed`
- `effect_state_changed`
- `effects_expired`
- `recovery_applied`
- `character_state_reconciled`

### 12.2 Payload expectations

`resource_state_changed` should include at least:

- `characterId`
- `resourceId`
- `changeKind`
- `before`
- `after`
- `reasonCode`
- `source`

`effect_state_changed` should include at least:

- `effectStateId`
- `characterId`
- `effectId`
- `changeKind`
- `beforeStatus`
- `afterStatus`
- `exclusiveSlotKey`
- `reasonCode`
- replacement linkage where relevant

`recovery_applied` should include:

- `characterId`
- `recoveryId`
- validation context
- resulting resource changes
- resulting effect changes

`character_state_reconciled` should include:

- `characterId`
- reconciliation trigger
- initialized resources
- recomputed maxima
- clamps performed

### 12.3 Visibility and explanation

Mutation existence must always be durable in the event log.

Visibility controls whether details are player-visible during normal play, not whether the mutation exists.

Epic 4 services should not generate prose explanations directly. Instead, they should return enough structured facts for later explanation writers to produce owner-facing summaries such as:

- why a resource changed
- why an effect expired
- why a slot conflict caused supersession
- why a recovery request failed

## 13. Failure Rules

Epic 4 should fail hard when:

- a referenced resource, effect, or recovery id is unknown
- a requested mutation crosses campaign or module boundaries
- a reload cannot safely reconcile live state
- a recovery request does not meet module requirements
- an expiry commit targets missing or non-active effects

There should be no best-effort fallback for live-state mutation.

## 14. Epic 5 Seam

Epic 4 owns:

- resource storage
- effect storage
- exclusivity
- expiry evaluation
- recovery validation and application

Epic 5 should later own:

- combatant roster
- turn and round cadence
- authoritative time passage
- production of progression context for expiry and recovery

The intended call direction is:

- Epic 5 supplies progression and recovery context
- Epic 4 services apply the resulting state transitions

Epic 5 should not need to redesign Epic 4 tables or mutation contracts.

## 15. Testing Requirements

Epic 4 implementation should ship with coverage for at least:

- resource repository constraints and CRUD
- effect repository lifecycle and exclusive-slot uniqueness
- projection on create and import
- reload reconciliation preserving current values
- clamp-on-reduced-max behavior
- reload failure on orphaned resource or invalid active effect state
- resource spend, restore, and set semantics
- effect apply, remove, supersede, reject, and expire semantics
- recovery acceptance and rejection
- expiry evaluation against explicit progression context
- integration wiring through bootstrap, registry, and MCP server
- event visibility and audit durability for Epic 4 state changes
- explicit proof that YAML reload cannot be used as a hidden refill path

## 16. Result

When Epic 4 is complete, the platform should be able to:

- host generic live resources outside static character sheets
- host generic ongoing effects and conditions with durable lifecycle state
- evaluate expiry from explicit progression context
- support concentration-style exclusivity through generic slot keys
- validate and apply module-defined recoveries with time requirements
- preserve auditability for hidden or owner-facing mechanical changes
- hand Epic 5 a clean state model to build combat and time on top of later

This completes the missing platform boundary between the current character and resolution work and the future combat/time and D&D module work.
