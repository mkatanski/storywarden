# Platform Capability Model Design

Date: 2026-04-20
Status: Draft for review

## 1. Summary

This spec defines the Phase 1 epic `Platform capability model`.

The goal is to expose the smallest credible set of bounded platform capability
families needed to ship the first real SRD-based D&D module without turning the
core runtime into a D&D-specific engine.

The approved direction in this draft is:

- keep the already-shipped platform foundations as the base:
  - resolution
  - resources, effects, and recovery
  - cadence and progression ledger
  - prompts, policy, audit, and narrative state
- do not reopen those foundations as part of this epic
- add only four new Phase 1 capability families:
  - `rules and compendium access`
  - `advancement and derived actor state`
  - `owned runtime collections`
  - `entity instantiation`
- keep D&D-specific semantics in system modules and authored SRD data
- make cross-family integration happen through pack-scoped refs, projected
  runtime state, and deterministic services rather than ad hoc module logic

This is a platform-boundary spec. It does not author the D&D module itself, and
it does not define final file layouts or implementation tasks for later epics.

## 2. Goals

### Primary goals

- Preserve the repo's system-agnostic runtime architecture.
- Preserve the storytelling-vs-mechanics boundary.
- Define only the capability seams that Phase 1 genuinely needs.
- Unblock:
  - `Rules and compendium foundation`
  - `Derived values and progression`
  - `Inventory, powers, and creatures runtime support`
- Keep the first D&D module achievable without requiring arbitrary module code.
- Make it clear what belongs in:
  - core contracts
  - system modules
  - authored rules and compendium data

### Non-goals for this spec

- Implementing the first D&D module
- Designing the full SRD content schema
- Designing a universal action or spell scripting engine
- Reopening existing resolution, resource/effect, cadence, policy, or audit
  architecture
- Solving Phase 2 setting and campaign authoring
- Allowing arbitrary executable system-module code

## 3. Current Context

The platform already has the hard mechanics-vs-storytelling split needed for a
serious game runtime:

- deterministic resolution
- durable resources, effects, and recovery
- durable cadence and time progression
- module loading and validation
- pack-scoped rules indexing
- auditability and hidden-mechanics visibility control

What Phase 1 still lacks is not another generic mechanics epic. It lacks a
clear way to add D&D-relevant runtime support without either:

- hardcoding D&D nouns into the core
- or falling back to vague module-local conventions and ad hoc projections

The missing surface is therefore a bounded capability model for the concerns
that sit between existing runtime foundations and the first serious D&D module:

- rules and compendium access
- derived values and character advancement
- owned item and ability state
- creature blueprints and instantiation

## 4. Existing Foundations That Stay Canonical

This epic should not redesign the platform foundations that already exist.

The existing core continues to own:

- deterministic resolution envelopes and tools
- persistent character envelopes
- resource, effect, and recovery runtime state
- cadence and progression timelines for time, combat, travel, and rest
- prompt and policy loading
- audit and explanation seams
- campaign pinning and pack-scoped module loading

The new capability model must layer on top of those surfaces.

Important naming rule:

- `progression` already means cadence and time progression in the shipped core
- Phase 1 character-build advancement should therefore use `advancement` in new
  platform contracts wherever possible

This avoids one of the easiest Phase 1 redesign traps.

## 5. Approaches Considered

### Approach A: One top-level family per missing D&D concern

Define separate first-class families for:

- compendium
- derived values
- advancement
- inventory
- powers
- creatures

Pros:

- maps cleanly to the roadmap language
- easy to assign to separate later epics
- makes each concern explicit

Cons:

- creates too many new top-level seams at once
- duplicates cross-family concepts such as refs, grants, and projections
- increases the risk of premature abstraction before the first D&D slice proves
  what actually needs reuse

### Approach B: One broad actor-centric platform model

Define one large actor capability plus compendium retrieval and let inventory,
powers, advancement, and creatures all hang off that shared actor model.

Pros:

- small number of surface areas
- unified data flow around actor state

Cons:

- high risk of turning the actor model into a secretly D&D-shaped runtime
- inventory, powers, creature blueprints, and advancement all become tightly
  coupled
- later epics would likely have to reopen the same large contract repeatedly

### Approach C: Thin bridge model on top of the shipped core

Keep the existing platform foundations intact and add only a few new bounded
Phase 1 families with shared pack-scoped refs and projection rules.

Pros:

- smallest credible delta from the current platform
- aligns with the three next Phase 1 epics without forcing one family per noun
- keeps reusable runtime seams explicit while allowing D&D-specific realization
  in module data
- avoids inventing a universal engine before the first serious module exists

Cons:

- some abstractions remain intentionally deferred
- the first D&D slice may still need D&D-targeted providers behind a generic
  contract for derived and advancement work

### Recommendation

Choose `Approach C`.

It is the smallest model that can still credibly support:

- normalized rules and compendium retrieval
- stable derived and advancement outputs
- owned item and ability state
- creature blueprint instantiation into live play

without reopening the existing runtime or hardcoding D&D semantics into core.

## 6. Recommended Phase 1 Capability Model

The capability model should be understood as:

- existing platform foundations remain unchanged
- four new top-level Phase 1 capability families are introduced
- each family has a narrow core contract
- each family is configured by system modules
- each family is populated by authored rules or compendium data

Recommended Phase 1 families:

1. `rules and compendium access`
2. `advancement and derived actor state`
3. `owned runtime collections`
4. `entity instantiation`

These four families are sufficient because:

- `rules and compendium access` unblocks retrieval and normalized SRD data
- `advancement and derived actor state` unblocks derived values and character
  advancement
- `owned runtime collections` unblocks inventory and power access without
  inventing a full action engine
- `entity instantiation` unblocks creatures as reusable local content rather
  than prose-only references

## 7. Cross-Family Design Rules

These rules apply across all four families.

### 7.1 Pack-scoped refs are the shared spine

New capability families should communicate through stable refs into the active
module pack, not by copying large blobs of authored data into runtime tables.

The core should assume only:

- a stable pack-scoped id
- a stable kind or family label where needed
- deterministic ownership and lookup rules

The core should not assume D&D-specific record kinds such as `spell`,
`subclass`, or `monster`.

### 7.2 Runtime state is projected, not hand-authored truth

Authored module data should describe durable source material.

Runtime tables should hold:

- projections
- owned instances
- access state
- derived outputs
- live mutable state

This preserves a clear distinction between authored source data and live play
state.

### 7.3 Existing mechanics services remain the execution path

The new families should not add a second mechanics runtime.

Execution still flows through the shipped platform surfaces:

- resolution
- resource and effect mutation
- cadence progression
- audit/event logging

Example:

- a power may grant access to an ability and point to rules or costs
- but using that power still resolves through existing deterministic services

### 7.4 Modules stay declarative

System modules may configure or declare capability usage, but they do not
execute arbitrary code in `v1`.

If a later epic needs a system-specific compiler or provider, that provider is a
platform implementation detail that consumes module-authored data. It is not
arbitrary module code.

### 7.5 Capability families are optional per module

The platform should not require every module to use all families.

Each system module should opt into only the families it needs.

That keeps the model reusable across lighter systems while still letting the
first D&D module use the richer families.

### 7.6 Capability usage is declared explicitly in `module.yaml`

This spec decides the declaration mechanism now.

Phase 1 should continue the existing manifest pattern already used for optional
capability blocks such as `resolution`, `cadence`, and `narrative`.

That means:

- capability usage is declared explicitly in `module.yaml`
- later family specs may still choose the exact block shapes and referenced
  files
- the question left open is the shape of each new block, not whether the
  manifest is the declaration surface

## 8. Capability Taxonomy

This section defines what belongs in:

- core platform contracts
- system modules
- authored rules or compendium data

### 8.1 Rules And Compendium Access

This family owns normalized local knowledge surfaces for live play.

Core platform contracts:

- pack-scoped record identity and lookup
- a generic rules-section envelope for indexed prose
- a generic compendium-record envelope for typed local entities
- retrieval surfaces for:
  - exact lookup
  - text search
  - structured filtering
  - relationship traversal
  - play-bundle assembly
- source attribution and rules-reference linkage

System module ownership:

- which compendium kinds the module uses
- kind-specific schema rules and relationship vocabularies
- which fields are searchable, filterable, or summarizable
- pack-local bundle recipes for common play questions

Authored rules and compendium data ownership:

- actual SRD rules sections and glossary entries
- actual spells, items, features, classes, species, backgrounds, and creature
  records
- D&D-specific tags and metadata such as school, rarity, challenge rating, or
  class list

Boundary rule:

- core knows there are records and refs
- modules and authored data decide what those records mean
- every lookup, search, filter, relationship traversal, and play bundle is
  scoped to the campaign's pinned `systemModuleId@systemModuleVersion`
- retrieval must not cross into another installed pack

### 8.2 Advancement And Derived Actor State

This family intentionally joins two related but different subcontracts:

- `advancement state`
- `derived outputs`

Phase 1 must keep them separate.

#### 8.2.1 Advancement state

Advancement state is canonical durable mechanics state.

It holds system-defined build progression facts such as:

- tracks
- ranks
- selections
- breakpoint choices

For D&D, that includes facts such as:

- class levels
- subclass choices
- feat or equivalent advancement selections
- other durable build choices that later mechanics depend on

Core platform contracts:

- a stable distinction between canonical advancement state and non-canonical
  derived outputs
- shared advancement-state envelopes or surfaces when runtime services need to
  read or mutate advancement facts
- deterministic invalidation triggers for any downstream projections affected by
  advancement changes

System module ownership:

- which advancement tracks exist
- which facts are canonical advancement state for that system
- how advancement state is authored, validated, and interpreted
- D&D-specific semantics such as multiclass structure, subclass breakpoints,
  and feature-source rules

Authored rules and compendium data ownership:

- progression tables
- breakpoint tables
- feature-source tables
- class, subclass, feat, and similar authored records that advancement points
  at

#### 8.2.2 Derived outputs

Derived outputs are non-canonical projections computed from:

- canonical advancement state
- other canonical build inputs
- module-authored rules and tables

Core platform contracts:

- durable storage for derived outputs separate from canonical build inputs
- recompute and invalidation lifecycle when relevant source state changes
- a fixed set of typed Phase 1 output categories rather than a generic grant
  envelope

Recommended Phase 1 typed outputs:

- derived numeric values and totals
- resource ceilings or maxima consumed by runtime state
- bounded access refs consumed by owned runtime collections
- bounded flags or tags consumed by other mechanics services

System module ownership:

- which typed outputs are produced
- how canonical inputs and module data feed those outputs
- D&D-specific derivations such as proficiency or expertise totals, spell save
  DCs, weapon bonuses, and class-limited maxima

Authored rules and compendium data ownership:

- formulas or declarative inputs for derived outputs
- proficiency or bonus tables
- SRD feature data that typed derived outputs may reference

Boundary rules:

- advancement state is canonical; derived outputs are not
- derived outputs may be rebuilt at any time from canonical state and authored
  data
- `derivedCache` or any future equivalent must never be the only source of
  truth for class levels, selections, or breakpoint choices
- Phase 1 uses fixed typed outputs, not a normalized generic `grant` envelope
- use `advancement` for build progression to avoid collision with cadence
  `progression`
- all advancement facts and derived outputs remain scoped to the campaign's
  pinned module coordinates
- this family does not require a universal formula engine in Phase 1

### 8.3 Owned Runtime Collections

This family owns owned instances and owned access state for things actors can
carry, equip, prepare, know, or otherwise use repeatedly.

It intentionally groups two closely related sub-capabilities:

- `inventory instances`
- `power access`

Core platform contracts:

- owner-scoped instance or access records keyed by pack-scoped refs
- quantity or count semantics where needed
- generic readiness, assignment, or placement state where needed
- optional instance-local mutable state bags for bounded runtime facts
- deterministic mutation surfaces for granting, revoking, equipping, stowing,
  preparing, or otherwise changing access state
- linkage into existing:
  - resources and effects
  - cadence
  - resolution
  - compendium refs

System module ownership:

- whether the module distinguishes items, equipment, powers, features, spells,
  rituals, prepared abilities, known abilities, or item-granted abilities
- which state transitions are legal
- which costs or gating rules point into existing resource or cadence systems
- D&D-specific semantics such as attunement, prepared spells, known spells,
  ritual eligibility, ammunition meaning, or feature-use grants

Authored rules and compendium data ownership:

- actual item records
- actual spell and feature records
- list membership metadata
- item properties
- source lists and access-relationship metadata
- SRD-specific power text and usage notes

Boundary rules:

- this family models ownership and access state, not arbitrary scripted
  execution
- D&D-specific nouns stay in module data
- live mutable state belongs in runtime tables, not in static compendium
  records
- all writes go through deterministic, auditable mutation paths
- hidden mechanics in this family must carry durable visibility metadata and
  remain available to `/audit`

### 8.4 Entity Instantiation

This family owns reusable entity blueprints and the deterministic path from a
blueprint into live runtime presence.

The first serious use case is creatures, but the core contract should stay more
generic than `monster support`.

Terminology split:

- starter character templates under `templates.characters` remain separate
  authoring-time import assets
- they are not part of this runtime family
- this family is about runtime entity instantiation for live play

Core platform contracts:

- reusable entity-blueprint refs stored in the active pack
- deterministic instantiation into runtime actor or encounter state
- summary projection for GM-facing context
- linkage from instantiated entities into:
  - cadence
  - resolution
  - resources and effects
  - compendium refs

System module ownership:

- how a blueprint maps into runtime actor state
- which blueprint kinds exist
- which blueprint fields are projected into summaries or combat state
- how system-owned creature or NPC data participates in existing runtime
  mechanics

Authored rules and compendium data ownership:

- actual creature, animal, or NPC stat blocks
- D&D-specific creature tags, senses, resistances, traits, and action text
- authored defaults that the module wants instantiation to seed

Boundary rules:

- blueprints are immutable authored source data
- instantiated runtime entities are separate live state
- creatures should not require every blueprint to be authored as a player-style
  character sheet
- every instantiation is scoped to the campaign's pinned
  `systemModuleId@systemModuleVersion`
- all instantiation and follow-on runtime mutation goes through deterministic,
  auditable write paths
- hidden mechanics surfaced by instantiated entities must carry durable
  visibility metadata and remain available to `/audit`

## 9. What Belongs Where

For Phase 1, the ownership split should be:

Core platform contracts:

- generic envelopes
- refs
- runtime storage
- deterministic mutation services
- retrieval interfaces
- projection and invalidation lifecycles
- cross-family transaction rules

System modules:

- capability selection
- mappings
- definitions
- track logic
- legality rules
- D&D-specific semantics expressed through module data and module-scoped
  configuration

Authored rules and compendium data:

- SRD source material normalized into local records
- tables, lists, stat blocks, and rule text
- concrete D&D entities and their metadata

Practical rule:

- if the runtime must store, query, mutate, or audit it generically, it belongs
  in a core contract
- if it describes how one system uses that contract, it belongs in the system
  module
- if it is concrete source content, it belongs in authored data

## 10. Non-Goals And Boundary Rules

Phase 1 should explicitly avoid the following mistakes.

### 10.1 Do not create a universal action engine

Inventory, powers, and creatures support should not quietly expand into
`actions/*.yaml` execution or general spell scripting.

### 10.2 Do not treat `derivedCache` as authored truth

Derived outputs should be treated as computed projections. They must not become
the long-term authored source of truth for build facts.

### 10.3 Do not overload `progression`

Cadence progression and character advancement are different concepts. If they
share the same platform noun, later epics will inherit a design bug.

### 10.4 Do not copy compendium blobs into runtime state

Runtime rows should hold refs plus the minimal live state they own. Large
compendium bodies remain authored source data.

### 10.5 Do not hardcode D&D nouns into core tables

Examples that should stay out of core contracts unless later generalized on
purpose:

- class
- subclass
- spell slot
- prepared spell
- attunement
- monster challenge rating
- armor proficiency

### 10.6 Do not let rules retrieval become untyped blob search

Phase 1 needs search, but it also needs stable local identities and
relationship-aware retrieval.

## 11. Likely Failure Modes

The biggest redesign risks are:

- `advancement and derived actor state` collapses back into a hidden D&D-only
  derived engine rather than a reusable canonical-state plus projection
  contract
- inventory and powers are merged so aggressively that neither has a clear
  runtime boundary
- creatures are modeled only as prose compendium records with no deterministic
  instantiation path
- creatures are modeled only as player-character sheets, creating a distorted
  runtime shape
- advancement directly mutates many other tables with no stable canonical state
  plus derived-output boundary
- the platform introduces D&D nouns into core storage instead of keeping them in
  module data
- compendium retrieval finalizes record envelopes that later runtime families
  cannot reference cleanly

## 12. Open Questions That Could Force Redesign

These questions should be resolved early in the next Phase 1 epics.

1. For `advancement and derived actor state`, what is the Phase 1 execution strategy:
   declarative formulas only, platform-shipped providers, or a hybrid?
2. What is the minimum fixed typed output set that Phase 1 needs beyond derived
   numeric values, resource ceilings, bounded access refs, and bounded flags?
3. How much generic state should `owned runtime collections` support in Phase 1
   beyond quantity, assignment, and bounded instance state?
4. Should item-granted powers use the same access model as character-granted
   powers, or parallel but related models?
5. Which blueprint fields must be shared and queryable across systems for
   `entity instantiation`, and which should remain module-specific bodies?
6. How should play bundles be assembled in `rules and compendium access`:
   prebuilt packets, retrieval-time joins, or a hybrid?
7. Can item-scoped or power-scoped mutable state be represented through
   existing resource and effect primitives, or does Phase 1 need a broader
   scoped-state contract?

## 13. Relationship To The Next Phase 1 Epics

This capability model should guide the next epics as follows.

`Rules and compendium foundation` should:

- define the record envelopes, refs, relationships, and retrieval surfaces for
  `rules and compendium access`

`Derived values and progression` should:

- define the concrete Phase 1 contract for `advancement and derived actor
  state`
- keep canonical advancement state separate from derived projections
- use fixed typed outputs rather than a generic `grant` envelope
- prefer `advancement` terminology for build progression

`Inventory, powers, and creatures runtime support` should:

- implement the concrete Phase 1 contracts for:
  - `owned runtime collections`
  - `entity instantiation`
- integrate with the existing resolution, resource/effect, and cadence systems
  rather than bypassing them

## 14. Result

If Phase 1 follows this capability model, the platform remains:

- system-agnostic in core
- explicit about which mechanics seams are reusable
- strict about keeping D&D-specific semantics in module data
- small enough to finish a first playable D&D SRD slice without inventing a
  second architecture

That is the intended outcome of this epic.
