# Derived Values And Progression Design

Date: 2026-04-20
Status: Draft for review

## 1. Summary

Phase 1 should treat `advancement and derived actor state` as one bounded
capability family with two separate subcontracts:

- canonical advancement state
- rebuildable derived outputs

The recommended Phase 1 shape is:

- keep canonical advancement facts inside canonical `moduleSheet` data
- require a normalized `AdvancementState` view at the provider boundary
- persist typed derived outputs in a dedicated projection store
- keep `runtime_characters.derived_cache_json` only as a compatibility mirror
  for the current resolution and resource pointer seams
- use a platform-invoked provider model, not a universal formula engine and
  not arbitrary module code
- ship the first serious D&D slice behind a D&D-targeted provider selected by
  module manifest config

This is the smallest credible design that:

- preserves the current character-runtime invariant that `moduleSheet` is
  canonical
- avoids turning `derivedCache` into hidden authored truth
- supports class levels and subclass breakpoints
- supports rebuildable numeric totals and resource maxima
- supports bounded access refs for later owned-runtime-collections work
- keeps D&D semantics in module data and a D&D-targeted provider rather than in
  generic core storage

## 2. Scope And Assumptions

This design is only for Phase 1 `Derived values and progression`.

It assumes:

- Phase 1 needs deterministic compile and rebuild behavior, not a generic
  level-up UX or mutation command suite yet.
- `Rules and compendium foundation` is responsible for record envelopes,
  relationships, and retrieval surfaces.
- This epic may require deterministic lookups into authored rules or
  compendium data, but it does not own those contracts.

This design does not define:

- inventory runtime state
- power execution
- creature runtime contracts
- a universal scripting or formula engine
- cadence or time `progression`

## 3. Current Seam Findings

The current runtime already establishes the right source-of-truth boundary, but
the derived-state seam is still provisional.

What is true today:

- `moduleSheet` is the canonical character document.
- `derivedCache` is persisted alongside it in `runtime_characters`.
- resolution profiles read numeric terms from `moduleSheet` or `derivedCache`
  through JSON pointers
- resource maxima and initial values can also read `derived_cache` pointers
- authoring examples explicitly document `derivedCache` as a temporary seam

What is missing or risky today:

- there is no typed derived-output store
- there is no canonical advancement contract beyond the new capability
  foundation types
- `reloadCharacter()` currently preserves arbitrary non-summary
  `derivedCache` fields instead of recomputing them
- current runtime behavior can therefore keep stale or accidental
  derived-state blobs alive

That means Phase 1 should not treat today's `derivedCache` contents as the new
long-term contract. It should treat them as a compatibility surface that needs
an explicit owner and rebuild lifecycle.

## 4. Approaches

### 4.1 Approach A: Keep `derivedCache` as the only derived-state contract

Shape:

- canonical advancement stays in `moduleSheet`
- one provider compiles directly into `derivedCache`
- resolution and resources keep consuming raw cache pointers

Pros:

- smallest storage change
- simplest migration from current runtime behavior
- fastest path to a working D&D slice

Cons:

- typed derived outputs remain implicit rather than contractual
- `derivedCache` stays too close to becoming hidden source of truth
- later inventory and power work would have to depend on provider-specific
  cache layouts instead of a stable typed interface

### 4.2 Approach B: Introduce platform-owned canonical advancement storage

Shape:

- add a separate canonical advancement store owned by the core platform
- project derived outputs from that store plus other canonical build inputs
- optionally keep `moduleSheet` for non-advancement content

Pros:

- very explicit advancement contract
- easier future generic mutation tooling
- clear read surface for later runtime services

Cons:

- reopens the current character-runtime invariant that `moduleSheet` is the
  canonical module-owned document
- creates immediate split-truth risk between `moduleSheet` and platform-owned
  advancement rows
- too large for the smallest credible Phase 1 design

### 4.3 Approach C: Keep canonical advancement in `moduleSheet`, add a typed
projection store, and mirror into `derivedCache`

Shape:

- canonical advancement facts remain module-owned and live in canonical
  `moduleSheet`
- provider extracts a normalized `AdvancementState` view from canonical inputs
- provider compiles typed `DerivedOutputDocument` projections
- core persists those typed outputs separately from `moduleSheet`
- core also persists a provider-owned `derivedCache` compatibility mirror for
  current pointer-based consumers

Pros:

- preserves the current character-runtime source-of-truth rule
- gives Phase 1 a real typed contract for derived outputs
- keeps `derivedCache` explicitly secondary
- supports a D&D-targeted provider without forcing a universal engine

Cons:

- adds one new projection store
- future generic advancement mutation tools still need provider-aware writes
  into canonical `moduleSheet`

### 4.4 Recommendation

Recommend **Approach C**.

It is the smallest approach that gives Phase 1 a stable contract instead of a
bag of cache pointers, while still respecting the repo's existing character
runtime architecture.

## 5. Recommended Phase 1 Contract

### 5.1 Canonical advancement state

Canonical advancement state is durable mechanics state.

In Phase 1:

- the canonical source remains `moduleSheet`
- the module must expose one provider-configured canonical advancement payload
  inside that sheet
- the provider must be able to parse that payload into a normalized
  `AdvancementState` view

This spec is **not** revising the already-merged foundation type in
`src/capabilities/types.ts`.

That merged contract is:

- `AdvancementState`
- `AdvancementTrackState`

and it intentionally does **not** include `trackRef`.

When the provider needs richer compile-time context, this spec uses a separate
provider-only read model rather than redefining `AdvancementState` with a second
meaning.

Recommended provider-only compile view:

```ts
type ProviderAdvancementTrackView = {
  trackId: string;
  trackRef: PackScopedRef;
  rank?: number;
  selections: PackScopedRef[];
  breakpointIds: string[];
};

type ProviderAdvancementView = {
  tracks: ProviderAdvancementTrackView[];
};
```

Notes:

- `trackId` keeps the meaning already established in the merged
  `AdvancementTrackState` contract.
- `trackRef` points at the authored track definition, such as a class or other
  advancement source, but only inside the provider-side compile view.
- `rank` is the durable numeric rank when that track uses one.
- `selections` hold durable choices such as subclass, feat, or equivalent
  advancement selections.
- `breakpointIds` are only for durable explicit breakpoint facts that are not
  already implied by `rank` plus `selections`. They should not redundantly
  restate every threshold the provider can derive.

For the first D&D slice, this supports:

- class levels
- multiclass track state
- subclass selections
- feat or ASI selections when those enter the supported slice

The core platform owns the normalized envelope only.

The module and provider own:

- what tracks mean
- what records `trackRef` points at
- how subclass or multiclass semantics work
- which advancement facts are stored directly versus derived from other
  canonical facts

### 5.2 Derived output categories

Phase 1 should keep the existing four derived-output kinds and add no new kinds
yet.

Recommended output kinds:

- `numeric_value`
  For totals, modifiers, passive scores, effective levels, proficiency bonus,
  armor class, spell save DC, attack bonuses, and similar numeric projections.
- `resource_ceiling`
  For maxima that drive runtime resource state such as hit dice, spell-slot
  ceilings, class-feature use caps, and similar integer ceilings.
- `access_ref`
  For bounded granted access such as class features, subclass features,
  legal spellcasting access, proficiency-group refs, or other pack-scoped
  entitlements.
- `flag`
  For bounded boolean gates consumed by later mechanics services.

Phase 1 should not add:

- a generic `grant` envelope
- arbitrary tag bags
- freeform metadata payloads

Boundary rule:

- `access_ref` models granted or legal access only
- prepared, known, equipped, or otherwise owned runtime access state belongs to
  the later `owned runtime collections` family
- if a module stores prepared or known spell state canonically in
  `moduleSheet`, the provider may read that canonical input, but it should not
  emit that state as a derived projection merely to mirror it

Recommended document shape:

```ts
type DerivedOutputDocument = {
  providerId: string;
  providerVersion: string;
  sourceSheetVersion: number;
  compiledAt: string;
  outputs: DerivedOutput[];
};
```

Behavior rules:

- `numeric_value`, `resource_ceiling`, and `flag` should be unique by `id`
  within one document.
- `access_ref` may repeat the same `id` for multiple refs.
- output ids are stable module/provider-owned identifiers, not core-owned D&D
  nouns.

### 5.3 Recompute and invalidation lifecycle

Phase 1 should use coarse full-character recompute, not incremental dependency
tracking.

Recompute triggers:

- successful character create
- successful import
- successful reload
- any future deterministic mutation of canonical advancement or other provider
  inputs
- explicit rebuild or repair command
- startup repair when projections are missing or stale

Stale conditions in Phase 1:

- no persisted derived-output document
- `sourceSheetVersion` mismatch
- `providerId` mismatch
- `providerVersion` mismatch
- explicit repair request

Recommended transaction sequence:

1. produce candidate canonical `moduleSheet`
2. validate the full document
3. invoke the selected provider
4. persist canonical `moduleSheet`
5. persist typed derived outputs
6. replace the provider-owned `derivedCache` compatibility mirror
7. run resource or effect reconciliation against the recomputed projections
8. roll back the full transaction if any step fails

Phase 1 should explicitly stop preserving arbitrary old derived-cache fields
across reloads.

Instead:

- provider-owned compatibility content is replaced wholesale on recompute
- reserved UI summary fields such as `displayName` and `summary` may still be
  layered in by the character service outside the mechanics contract

### 5.4 Provider and compiler execution strategy

Phase 1 should use a **platform-invoked provider contract**.

That means:

- no arbitrary module code execution
- no universal formula engine
- deterministic providers selected by manifest config

Recommended interface shape:

```ts
type AdvancementDerivedStateProvider = {
  id: string;
  version: string;
  compile(input: {
    characterId: string;
    sheetVersion: number;
    moduleSheet: Record<string, unknown>;
    config: AdvancementDerivedActorStateConfig;
    rules: AdvancementRulesLookup;
  }): {
    advancementState: AdvancementState;
    providerAdvancementView: ProviderAdvancementView;
    derivedOutputs: DerivedOutputDocument;
    derivedCacheView: Record<string, unknown>;
  };
};
```

Important boundary rules:

- `advancementState` is the merged foundation envelope for normalized
  advancement facts
- `providerAdvancementView` is a provider-only compile-time read model, not a
  second durable canonical source of truth
- canonical advancement facts still live in `moduleSheet`
- `derivedOutputs` are rebuildable projections
- `derivedCacheView` exists only to support current pointer-based runtime seams

Recommended Phase 1 execution strategy:

- the core platform ships the provider interface and lifecycle
- Phase 1 may ship one D&D-targeted provider such as `dnd5e_srd_v1`
- that provider reads module-authored data through pack-scoped deterministic
  lookups
- later systems may use different providers or a shared helper if reuse becomes
  credible

### 5.5 Module manifest and config surface

The module manifest should extend the capability declaration with an optional
family config block.

Recommended manifest shape:

```yaml
capabilities:
  families:
    - advancement_derived_actor_state
  advancementDerivedActorState:
    provider: dnd5e_srd_v1
    config: capabilities/advancement-derived-state.yaml
```

Config file shape:

```yaml
canonicalAdvancementPath: /mechanics/advancement
```

This config intentionally stays small.

The core platform needs to know only:

- which provider to invoke
- where the canonical advancement payload lives in `moduleSheet`

> Update (SW-26): the first version of this config also declared `lookupRoles` and
> `compatibility.derivedCacheLayout`. Nothing read them, so they were removed. What a provider
> reads is now fixed by its typed lookup: `AdvancementDerivedStateProvider<TLookup>` carries a
> `lookupSchema`, and the registry checks every caller-supplied lookup against it before
> `compile` runs.

The lookup surfaces a provider relies on are intentionally not literal authored `kind` ids.

Agent1's rules and compendium work may satisfy them through whatever normalized
record kinds, relationships, or retrieval joins that epic approves.

The config should not become:

- a universal formula language
- a second character schema
- a raw compendium-envelope clone

### 5.6 Dependency boundaries with rules and compendium data

This epic needs deterministic provider lookup inputs from Agent1's work, but it
does not own those data shapes.

Minimum handshakes needed from `Rules and compendium foundation`:

1. Stable pack-scoped refs with `{ kind, id }` identity.
2. Deterministic lookup by ref inside the pinned module pack.
3. Stable lookup roles or equivalent deterministic surfaces for:
   advancement-track definition resolution,
   subclass-option resolution when the supported slice needs it,
   breakpoint or rank progression resolution,
   scaling-value resolution,
   granted-feature resolution,
   resource-scaling resolution where derived ceilings depend on authored data.
4. A relationship-aware lookup path so the provider can answer questions such
   as:
   `which features does this class track grant at this rank?`
   `which subclass becomes legal or active at this breakpoint?`
   `which scaling table applies to this resource ceiling or spellcasting cap?`
5. Stable ref identities for anything the provider needs to emit as an
   `access_ref`.

This epic does **not** need Agent1 to finalize:

- GM-facing search UX
- retrieval ranking
- play-bundle assembly
- a generic narrative retrieval shape

It needs deterministic compile-time lookups, not fuzzy runtime retrieval.

### 5.7 Ownership split

Core platform contracts own:

- the distinction between canonical advancement state and derived projections
- the normalized `AdvancementState` and `DerivedOutputDocument` envelopes
- provider invocation lifecycle
- invalidation and recompute triggers
- atomic persistence and rollback behavior
- the rule that `derivedCache` is compatibility-only

System modules own:

- provider selection
- canonical advancement payload placement inside `moduleSheet`
- provider config values
- which output ids and compatibility-cache paths exist
- how resolution and resource definitions point at compatibility values

Authored data owns:

- class, subclass, feat, and other advancement records
- progression or breakpoint tables
- feature-source relationships
- proficiency and scaling tables
- any ref targets emitted in `access_ref` outputs

## 6. What Phase 1 Explicitly Needs

Beyond the current capability examples, Phase 1 does **not** need extra output
kinds.

What it does need is sharper semantics:

- canonical class and subclass facts stay out of `derivedCache`
- typed numeric totals are first-class
- resource ceilings are first-class
- bounded access refs are first-class
- boolean flags remain narrow and optional

For the first SRD-based D&D slice, the minimum supported results should cover:

- effective level math needed for class progression
- proficiency-bonus style numeric totals
- saving throw, skill, attack, defense, and passive numeric totals
- resource maxima such as hit dice and class-limited use caps
- granted or legal feature or spell access refs

## 7. Non-Goals

Phase 1 is not trying to do the following:

- invent a shared cross-system formula engine before shipping D&D
- make cadence `progression` and character `advancement` share one contract
- add inventory instances or equipped-item runtime state
- add spell execution or action scripting
- store full compendium blobs in runtime tables
- create a generic grant or rules-effect envelope
- hardcode D&D nouns into core database tables

## 8. Failure Modes And Redesign Risks

The highest risks are:

- `derivedCache` remains the real contract in practice because typed outputs are
  not persisted or consumed anywhere
- a separate canonical advancement store is introduced and drifts from
  `moduleSheet`
- the provider surface becomes a disguised formula engine
- the D&D provider starts parsing unstructured compendium blobs instead of using
  stable lookups
- output kinds expand prematurely because the real consumer boundary is still
  unclear
- access refs are overloaded into inventory-instance behavior
- breakpoint facts are redundantly stored in both canonical state and derived
  outputs

## 9. Recommendation

Phase 1 should:

- keep canonical advancement in canonical `moduleSheet`
- require a normalized provider-readable advancement view
- persist typed derived outputs separately from canonical inputs
- mirror provider-owned compatibility data into `derivedCache`
- ship a D&D-targeted provider selected by module config
- depend on Agent1 only for deterministic pack-scoped authored-data lookups

That is the smallest credible design that supports the first serious D&D slice
without pretending the platform already needs a universal derived-value engine.
