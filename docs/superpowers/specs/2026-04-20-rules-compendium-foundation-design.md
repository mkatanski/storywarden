# Rules And Compendium Foundation Design

## 1. Summary

This spec defines the Phase 1 epic `Rules and compendium foundation`.

The goal is to extend the current pack-scoped rules lookup into the smallest
credible local knowledge model that supports:

- exact lookup
- text search
- structured filtering
- relationship traversal
- play-bundle assembly for live GM use

The recommended model is a bounded three-layer design inside the active pinned
module pack:

1. `rules sections`
   authoritative normalized prose for rules, glossary entries, exceptions, and
   procedures
2. `compendium records`
   typed local entities such as spells, items, features, classes, species, and
   creatures
3. `play bundles`
   ephemeral, recipe-driven retrieval packets assembled from rules sections,
   records, and explicit relationships

The core stays system-agnostic by knowing only:

- pack-scoped refs
- generic rules-section envelopes
- generic compendium-record envelopes
- typed facet values for filtering
- explicit relationship edges
- source attribution envelopes
- retrieval and bundle assembly interfaces

The module owns:

- which record kinds exist
- each kind's data schema
- which fields are searchable or filterable
- the relationship vocabulary
- bundle recipes

The authored data owns the actual SRD content.

This keeps the platform generic, keeps retrieval pack-scoped, avoids untyped
blob search, and creates stable refs that later Phase 1 families can reuse.

## 2. Goals

### Primary goals

- Preserve the system-agnostic core.
- Keep every lookup scoped to the campaign's pinned
  `systemModuleId@systemModuleVersion`.
- Keep authored rules and compendium data separate from runtime mutable state.
- Let the first `dnd5e-basic` slice retrieve rules and records locally without
  rereading raw documents.
- Give later Phase 1 families stable pack-scoped refs to point at.
- Keep D&D-specific semantics in module data, not in core contracts.

### Non-goals for this spec

- vector retrieval
- text-first import or imported campaign artifacts
- plugin or hybrid module execution
- arbitrary module code
- a universal knowledge graph
- a universal action engine
- cross-pack retrieval
- arbitrary search over untyped JSON blobs

## 3. Current Context

The current platform already provides strong foundations that this spec should
extend rather than replace.

### 3.1 What exists now

- `src/rules/rules-service.ts` indexes module rules into `rules_sections` plus
  SQLite FTS and already supports optional `packId` scoping.
- `src/rules/rules-pack.ts` already converts a loaded module into a pack id of
  `<system-id>@<version>`.
- `src/modules/types.ts` and `src/modules/validation.ts` load strict
  declarative module files, resolve rule paths inside the module root, and
  reject malformed or escaping paths.
- `src/capabilities/types.ts` already defines the Phase 1 capability family
  `rules_compendium_access` and already ships a generic `PackScopedRef` shape:
  `{ kind, id }`.
- `src/app/bootstrap.ts` currently indexes the active module pack at session
  boot and builds a bounded rules context from pack-scoped search hits.

### 3.2 Current limitations

Today the rules model is intentionally narrow:

- module rule documents are only `{ id, title, text }`
- the rules service only indexes prose sections
- there is no normalized compendium record model
- there is no relationship model
- there is no play-bundle assembly contract
- the GM context packet only receives a small list of matching rule text

That is sufficient for a smoke pack, but not for a real D&D slice with spells,
features, monsters, and pack-local rule relationships.

### 3.3 Compatibility constraint

This spec should feel like an extension of the current model, not a rewrite:

- current pack scoping stays canonical
- current strict module validation style stays canonical
- current `PackScopedRef` shape stays canonical
- current rule documents should map forward without needing a D&D-specific core

## 4. Design Rules

These rules govern the whole design.

### 4.1 The active pack is the hard boundary

Every rules section, record lookup, relationship traversal, and play-bundle
assembly is scoped to the active campaign's pinned module pack.

Phase 1 does not allow authored cross-pack refs.

### 4.2 Rules data is authored truth, runtime data is projected truth

Rules sections and compendium records are immutable authored source material.

Runtime tables may later store:

- projections
- ownership state
- access state
- instantiated entities
- mutable counters and resources

But they do not become the source of truth for authored content.

### 4.3 Search and filters only operate on declared surfaces

Phase 1 must not let compendium retrieval degrade into "store arbitrary JSON and
grep it later."

Search and filtering operate only on:

- explicit rules-section text
- explicit record search text
- explicit record aliases
- explicit typed facet values
- explicit relationships

The module decides which fields project into those surfaces.

### 4.4 Intrinsic facts use facets, cross-record facts use relationships

Use `facets` for values intrinsic to one record, such as:

- spell level
- school
- ritual
- concentration
- creature challenge rating
- item category

Use `relationships` when a fact points at another pack-scoped entity, such as:

- spell available to class
- feature granted by class
- item grants spell
- creature references condition

Relationships are the authoritative representation for cross-record facts in
Phase 1.

Facets must not duplicate those facts as ref-valued projections.

This keeps filtering and traversal cleanly separated.

### 4.5 Summary first, detail second

The GM should usually consume:

- compact summaries first
- exact detail text second

That rule applies to rules sections, records, and play bundles.

## 5. Approaches Considered

### Approach A: Thin extension of the current prose index plus generic blobs

Keep the current rules-section model mostly unchanged and add compendium JSON
records that are searched mainly by name and free text.

Pros:

- closest to the current implementation
- low authoring overhead at first
- minimal upfront schema work

Cons:

- structured filtering becomes weak or ad hoc
- relationship traversal becomes bespoke per kind
- later runtime families cannot rely on stable typed retrieval surfaces
- retrieval quickly drifts toward untyped blob search

Result:

Not recommended. It is too small for the actual retrieval requirements.

### Approach B: Universal node-edge knowledge platform

Model rules sections, compendium entries, and future campaign artifacts as one
generic node-and-edge system with a broad query language.

Pros:

- flexible
- highly expressive
- potentially reusable for later campaign/import work

Cons:

- too abstract for the first D&D slice
- high risk of overdesign before real usage proves the right seams
- harder to validate and author cleanly
- encourages a platform-first graph model instead of a bounded SRD retrieval
  model

Result:

Not recommended for Phase 1. It solves future problems before the first
playable slice exists.

### Approach C: Bounded envelopes plus declared facets, relationships, and recipes

Introduce:

- richer rules-section envelopes
- generic typed compendium-record envelopes
- typed facet projections
- explicit relationship edges
- module-authored play-bundle recipes

The core stores and retrieves those generic shapes, while the module owns their
meaning.

Pros:

- satisfies all Phase 1 retrieval requirements
- keeps core contracts system-agnostic
- gives later families stable refs without hardcoding D&D nouns into core
- aligns with the current strict module-loading style
- avoids universal-graph overreach

Cons:

- requires explicit module schemas and retrieval metadata
- imposes some authoring discipline up front
- still leaves a few slice-shaping choices open for later Phase 1 work

### Recommendation

Choose Approach C.

It is the smallest model that supports exact lookup, text search, structured
filtering, relationship traversal, and play-bundle assembly without turning the
core into a D&D-specific content runtime.

## 6. Recommended Phase 1 Model

The recommended model has five core content concepts:

1. `pack-scoped refs`
2. `rules sections`
3. `compendium records`
4. `relationship edges`
5. `play-bundle recipes`

The core owns the envelopes and retrieval surfaces.
The module owns the kinds, vocabularies, and schemas.
The authored data owns the actual content.

## 7. Pack-Scoped Refs And Identity Rules

### 7.1 Canonical ref shape

Phase 1 should continue using the existing canonical ref shape:

```ts
type PackScopedRef = {
  kind: string;
  id: string;
};
```

This ref is resolved only inside the active pack.

### 7.2 Reserved and module-defined kinds

Phase 1 should reserve one kind in the core contract:

- `rules_section`

All other kinds are module-defined, for example:

- `spell`
- `feature`
- `class`
- `creature`

The core treats those as opaque kind ids.

Pack-scoped refs may point at:

- compendium record kinds
- `rules_section`
- other stable module-local definition kinds used by other capability families,
  such as `effect`, when a retrieval record needs an explicit cross-family link

### 7.3 Identity rules

Identity in Phase 1 should work as follows:

- rules sections are uniquely identified by `(packId, rules_section, id)`
- compendium records are uniquely identified by `(packId, kind, id)`
- the same `id` may appear in different kinds inside one pack
- authored refs omit `packId` because pack scope comes from the active campaign
- any authored ref to an unknown kind or unknown id is invalid
- any authored cross-pack ref is invalid

### 7.4 Name lookup rules

Exact name lookup should stay bounded and deterministic:

- canonical exact identity is always `{ kind, id }`
- records may also declare `name` and `aliases`
- normalized `name` and `aliases` must be unique within a `(packId, kind)`
  namespace
- cross-kind name collisions are allowed and must return disambiguated results
  rather than silently picking a winner

This keeps human-friendly lookup possible without weakening stable ids.

## 8. Rules-Section Envelope

Rules sections remain the authoritative normalized prose surface for live rules
support.

### 8.1 Required envelope

```ts
type RulesSectionEnvelope = {
  kind: 'rules_section';
  id: string;
  title: string;
  text: string;
  summary?: string;
  sectionType?: string;
  tags?: string[];
  linkedRules?: PackScopedRef[];
  relationships?: RelationshipEdge[];
  source: SourceAttribution[];
};
```

### 8.2 Field intent

- `id`
  stable pack-local identity
- `title`
  human-readable heading
- `text`
  authoritative detailed prose used for explanation and quoting
- `summary`
  compact play-time answer when the section is too long to inject verbatim
- `sectionType`
  module-local category such as `glossary`, `procedure`, `exception`, or
  `condition`
- `tags`
  module-local topical labels for filtering
- `linkedRules`
  explicit links to other rules sections that should travel with this section
- `relationships`
  optional non-rules semantic links when a section points to records
- `source`
  provenance back to authored source material

### 8.3 Minimum forward-compatibility rule

Current module rule documents already map into this envelope:

- existing `id` stays `id`
- existing `title` stays `title`
- existing `text` stays `text`
- new metadata fields default empty

That gives a clean migration path from the current loader and rules service.

## 9. Compendium-Record Envelope

Compendium records are the typed local entities that the GM retrieves during
play.

### 9.1 Required envelope

```ts
type CompendiumRecordEnvelope = {
  kind: string;
  id: string;
  name: string;
  aliases?: string[];
  summary: string;
  text?: string;
  tags?: string[];
  facets?: FacetValue[];
  linkedRules?: PackScopedRef[];
  relationships?: RelationshipEdge[];
  source: SourceAttribution[];
  data: unknown;
};
```

### 9.2 Required supporting types

```ts
type FacetValue =
  | { key: string; type: 'string'; value: string }
  | { key: string; type: 'string[]'; values: string[] }
  | { key: string; type: 'number'; value: number }
  | { key: string; type: 'boolean'; value: boolean };
```

Facet values are intentionally scalar or scalar-list projections only.

Phase 1 does not allow ref-valued facets.

If a fact points at another record or stable module definition, it must be
represented authoritatively as a relationship or `linkedRules` edge.

### 9.3 Field intent

- `kind`
  module-defined record kind
- `id`
  stable pack-local identifier
- `name`
  primary exact-lookup and display label
- `aliases`
  additional normalized exact-lookup keys
- `summary`
  compact play-time summary
- `text`
  detailed descriptive or rules text when the record has one
- `tags`
  module-local broad labels
- `facets`
  typed projected values for filtering and limited structured display
- `linkedRules`
  reserved direct links to authoritative `rules_section` refs
- `relationships`
  explicit cross-record or cross-section edges
- `source`
  provenance
- `data`
  module-owned structured body validated against the kind schema

### 9.4 Important boundary rule

`data` is not a search surface.

The platform may store it and return it, but Phase 1 search and filters work
only through:

- `name`
- `aliases`
- `summary`
- `text`
- `tags`
- `facets`
- `relationships`
- `linkedRules`

That prevents arbitrary blob retrieval while still preserving structured module
content for later families.

## 10. Relationship Model

Relationships make retrieval relationship-aware without forcing a universal
graph platform.

### 10.1 Relationship edge shape

```ts
type RelationshipEdge = {
  kind: string;
  target: PackScopedRef;
  qualifiers?: FacetValue[];
};
```

The source ref is the enclosing rules section or record.

### 10.2 Relationship rules

- relationships are directed
- relationships are authored once on the source node
- the retrieval layer should support reverse traversal from the indexed edge set
- `kind` is module-local vocabulary, not a core enum
- `qualifiers` are optional typed metadata used for bounded filters such as
  level, source track, or access mode

### 10.3 What belongs in relationships

Good relationship examples:

- spell `available_to` class
- feature `granted_by` class with qualifier `level=2`
- item `grants_access` spell
- creature `references_condition` condition
- rules section `clarifies` feature

Bad relationship examples:

- spell level
- item rarity
- creature challenge rating

Those are intrinsic facts and belong in `facets`, not in relationships.

### 10.4 Module ownership

The module should declare, per relationship kind:

- allowed source kinds
- allowed target kinds
- allowed qualifier keys and types
- whether reverse traversal is meaningful for user-facing retrieval

The core only validates and indexes the generic edge shape.

## 11. Retrieval Surfaces

Phase 1 should expose separate but composable retrieval surfaces.

### 11.1 Exact lookup

Required surfaces:

- `getRulesSection(refOrId)`
- `getCompendiumRecord(ref)`
- `getCompendiumRecordByKey(kind, idOrNameOrAlias)`

Rules:

- exact lookup by `{ kind, id }` is always canonical
- name/alias lookup is allowed only within a kind
- pack scope is always implied by the active campaign

### 11.2 Text search

Required surfaces:

- `searchRulesSections(query, options)`
- `searchCompendium(kind, options)`

Rules-section search should operate over:

- `title`
- `summary` when present
- `text`

Compendium search should operate over:

- `name`
- `aliases`
- `summary`
- `text` when present
- module-declared search tags when appropriate

### 11.3 Structured filtering

Required surface:

- `searchCompendium(kind, { filters, query? })`

Rules:

- filtering is kind-scoped in Phase 1
- filters operate only on declared `facets`
- filter values are type-checked against the kind's declared filter schema
- cross-kind ad hoc filtering is deferred

This is sufficient for examples such as:

- spells by level
- features by level
- items by category
- creatures by challenge rating or tag

### 11.4 Relationship traversal

Required surface:

- `getRelated(ref, options)`

Options should be bounded to:

- relationship kinds
- direction: outbound or reverse
- target kinds
- qualifier filters
- result limit

This surface supports use cases such as:

- spells available to a class
- features granted by a class at a level
- rules sections linked to a spell or feature
- creatures linked to a condition
- records returned by reverse traversal after kind-scoped facet filtering

### 11.5 Important surface rule

Phase 1 does not need one giant generic query language.

Separate exact, search, filter, and relationship surfaces are sufficient and
clearer.

Queries that mix intrinsic and cross-record facts should compose those surfaces
rather than duplicating relationships into facets.

Example:

- "spells available to wizard at level 1" uses relationship traversal for class
  membership and scalar facet filtering for spell level

## 12. Play-Bundle Model

Play bundles are the retrieval-time packets that turn the other surfaces into
something directly usable by the live GM.

### 12.1 Bundle purpose

A play bundle answers questions such as:

- what matters for this spell use
- what matters for this attack
- what matters for this rest or recovery
- what matters for this feature
- what matters for this creature in the current moment

### 12.2 Bundle shape

```ts
type PlayBundle = {
  recipeId: string;
  focusRefs: PackScopedRef[];
  records: CompendiumRecordEnvelope[];
  rulesSections: RulesSectionEnvelope[];
  relationships: Array<{
    source: PackScopedRef;
    kind: string;
    target: PackScopedRef;
    qualifiers?: FacetValue[];
  }>;
};
```

`PlayBundle` is ephemeral retrieval output, not durable authored content and not
runtime mutable state.

### 12.3 Bundle recipe model

The recommended bundle strategy is a hybrid:

- the module authors named recipes
- the runtime supplies seed refs
- the core executes bounded retrieval-time expansion

Each recipe should declare:

- the supported seed kinds
- which direct linked rules to include
- which relationship kinds may be traversed
- whether one bounded follow-up hop is allowed
- the maximum counts for included records, rules sections, and relationships

### 12.4 Bundle assembly primitives

Phase 1 only needs these assembly primitives:

- include the seed refs
- include each seed's direct `linkedRules`
- follow selected relationships from the seed refs
- optionally follow one additional bounded hop when the recipe explicitly allows
  it
- include `linkedRules` from any included records
- deduplicate by `(kind, id)`
- hard-cap counts to protect the GM context packet

### 12.5 Why this is the recommendation

This hybrid model is better than the alternatives:

- prebuilt static bundles only
  too brittle and combinatorial
- retrieval-time joins only
  too open-ended and too likely to overfetch

Recipe-driven assembly keeps author intent explicit while still adapting to the
specific seed records involved in the current turn.

## 13. Source Attribution Model

Source attribution is distinct from local rules linkage.

### 13.1 Required attribution envelope

```ts
type SourceAttribution = {
  sourceId: string;
  citation: string;
  locator?: string;
  excerptRef?: string;
};
```

### 13.2 Field intent

- `sourceId`
  stable id into a module-owned source catalog that resolves to the underlying
  authored source artifact
- `citation`
  human-readable source label such as a chapter, section, or title
- `locator`
  stable section or heading locator
- `excerptRef`
  stable excerpt anchor when the source material is chunked or normalized

### 13.3 Boundary rule

Keep these concepts separate:

- `linkedRules`
  links to local normalized `rules_section` content in the active pack
- `source`
  provenance back to authored source material

One supports runtime reasoning.
The other supports trust, review, and later correction.

### 13.4 Why this model fits Phase 1 and later phases

This attribution envelope is already compatible with the later import strategy,
which expects:

- source file
- source section
- source excerpt reference

Phase 1 does not need import, but it should not paint later attribution into a
corner.

## 14. What Belongs Where

### 14.1 Core platform contracts

The core should own:

- the generic rules-section envelope
- the generic compendium-record envelope
- the generic relationship edge envelope
- the generic facet value types
- the generic source attribution envelope
- pack-scoped ref validation and resolution
- pack-scoped storage and indexing
- exact lookup, text search, structured filtering, relationship traversal, and
  play-bundle assembly interfaces
- strict enforcement that retrieval never escapes the active pack

The core should not own:

- D&D record kinds
- D&D filter names
- D&D relationship names
- D&D bundle recipes
- D&D legality rules

### 14.2 System modules

The system module should own:

- whether `rules_compendium_access` is used
- which compendium kinds exist
- each kind's body schema
- which fields project into `summary`, `text`, `tags`, and `facets`
- which facet keys are searchable or filterable
- the relationship vocabulary and qualifier schema
- bundle recipe declarations
- the source catalog
- file locations for the authored rules and compendium data

### 14.3 Authored rules and compendium data

The authored data should own:

- actual rules sections
- actual spells, items, features, classes, species, backgrounds, creatures, and
  conditions
- actual summaries and detail text
- actual facet values
- actual relationship edges
- actual source attribution

### 14.4 Practical ownership rule

- if the runtime must index, validate, and retrieve it generically, it belongs
  in a core contract
- if it explains how one system uses the generic contract, it belongs in the
  module
- if it is concrete SRD content, it belongs in authored data

## 15. Minimum Record Kinds For The First `dnd5e-basic` Slice

This section assumes the smallest credible first `dnd5e-basic` slice is still a
real playable D&D slice, not only starter templates plus prose.

That means it should support at least:

- starter characters
- starter monsters
- starter items
- starter spells
- core rules sections needed to run those elements

### 15.1 Required rules-section surface

In addition to record kinds, the module needs `rules_section` entries for at
least:

- ability checks and saving throws
- combat flow and initiative
- attack and damage basics
- spellcasting basics
- rest and recovery basics
- condition text for the supported slice

### 15.2 Minimum compendium record kinds

The minimum useful record kinds are:

1. `class`
   needed for feature relationships and spell-list relationships
2. `species`
   needed for character creation lookup and species-linked traits
3. `background`
   needed for character creation lookup and starter package retrieval
4. `feature`
   needed for class, species, and background feature lookup plus feature bundles
5. `spell`
   needed for exact lookup, class-list traversal, and spell-use bundles
6. `item`
   needed for equipment and item lookup without prematurely splitting the core
   into D&D-specific item nouns
7. `creature`
   needed for monster and beast lookup plus later entity instantiation
8. `condition`
   needed as reusable local content referenced by spells, features, creatures,
   and rules sections

### 15.3 Conditional advancement kinds

`subclass` and `feat` are conditional first-class kinds.

Rule:

- if the supported slice includes selectable subclass advancement, `subclass`
  must exist as a first-class kind with stable refs
- if the supported slice includes selectable feat advancement, `feat` must
  exist as a first-class kind with stable refs
- if the first slice intentionally excludes those selections, they must not
  appear in canonical advancement state, breakpoint choices, or derived access
  refs for that slice

They must not be half-present through prose only or inlined anonymous bodies if
the advancement family needs stable refs to them.

### 15.4 Condition boundary

`condition` records are retrieval content, not mutable runtime state.

The authoritative mutable runtime identity for an applied mechanical condition
remains the existing module effect definition used by the effect runtime.

Rule:

- if a condition in the supported slice is mechanically applied through the live
  effect runtime, the `condition` record should map 1:1 to the authoritative
  module effect definition through a stable pack-scoped ref, typically a
  relationship targeting an `effect` ref
- the runtime continues to store and mutate the effect definition id as the
  canonical live state identity
- the `condition` record exists for lookup, summaries, bundle assembly, and
  rules linkage
- purely explanatory conditions with no runtime lifecycle may omit that effect
  mapping, but the module should make that explicit

This avoids creating separate competing identifier spaces for retrieved
condition content and applied runtime state.

### 15.5 Why this is the minimum

This set is large enough to support:

- exact lookup of the most common play-time entities
- spell-by-class and feature-by-class-and-level traversal
- item and creature retrieval for live GM use
- reusable condition references instead of duplicating rule text everywhere

It is still smaller than a full SRD model because it may defer:

- `weapon` as a separate kind
- `armor` as a separate kind
- `magic_item` as a separate kind
- `action` as a standalone content kind

`subclass` and `feat` may be deferred only when the first slice excludes those
selectable advancement paths entirely.

Those other kinds can be added later if the first slice truly needs them.

## 16. Recommended Retrieval Semantics For The First Slice

For the first `dnd5e-basic` slice, the model should support at least these
queries cleanly:

- exact spell lookup by id, name, or alias
- exact creature lookup by id or name
- text search across core rules sections
- spells filtered by level
- features filtered by level
- items filtered by category
- creatures filtered by challenge rating or tag
- traversal from a spell or feature to linked rules sections
- traversal from a class to related features and spells
- composed class-linked queries such as:
  - class traversal plus spell-level filtering
  - class traversal plus feature breakpoint qualification
- play-bundle assembly for:
  - `spell_use`
  - `feature_use`
  - `attack`
  - `rest_or_recovery`
  - `creature_lookup`

The exact recipe ids are module-owned, but the bundle shapes should support
those use cases.

## 17. Recommended Authoring Direction

Phase 1 should continue the current declarative authoring style.

Recommended authoring split:

- keep `rules/` for rules-section documents
- add a module-owned compendium authoring area for records, relationship
  declarations, recipes, and source catalog data
- validate all of it through the same contained-path, strict-schema approach the
  loader already uses

This spec does not lock the final manifest field names, but it does lock the
responsibility split:

- rule file paths remain a module concern
- compendium file paths become a module concern
- the core should not infer kinds or recipe shapes from directory names alone

## 18. Non-Goals And Boundary Rules

Phase 1 should explicitly avoid these mistakes.

### 18.1 Do not build a universal knowledge graph

The goal is bounded local retrieval for a first SRD slice, not a grand unified
content graph for every future artifact type.

### 18.2 Do not search arbitrary record bodies

If a field must be searchable or filterable, project it explicitly into
`summary`, `text`, `tags`, `facets`, or `relationships`.

### 18.3 Do not let bundle assembly become a hidden rules engine

Play bundles gather relevant content.
They do not execute mechanics and do not replace the shipped deterministic
services.

### 18.4 Do not copy compendium blobs into runtime mutable state

Runtime rows should later store refs and live mutable state, not large static
record bodies.

### 18.5 Do not hardcode D&D nouns into core contracts

Examples that should stay out of core enums and tables unless deliberately
generalized later:

- spell slot
- prepared spell
- attunement
- subclass
- challenge rating

### 18.6 Do not allow pack leakage

Every lookup, traversal, and bundle must stay inside the active pinned pack.

## 19. Likely Failure Modes

The main redesign risks are:

- compendium records are stored as opaque JSON with weak projected metadata,
  forcing later features back into blob search
- too many D&D facts are modeled as relationships when they are really facets
- too many cross-record facts are modeled as scalar facets when they should be
  traversable refs
- bundle recipes are too static and proliferate into brittle hand-authored
  packets
- bundle assembly is too dynamic and starts acting like a generic query planner
- source attribution is omitted or too lossy to support review
- the first slice collapses all items or all creature data into one huge
  unstructured text field
- future runtime families cannot reference record ids and relationship results
  cleanly

## 20. Open Questions That Could Force Redesign

These questions should be settled early in the next Phase 1 epics.

1. What is the exact first playable `dnd5e-basic` slice:
   does it include subclass and feat content immediately, or can those remain
   deferred?
2. Is one generic `item` kind enough for the first slice, or does actual usage
   force an early split between mundane equipment and magic items?
3. How much creature body detail must be normalized now for later
   `entity_instantiation`, and how much can remain module-owned structured data?
4. Should bundle recipes allow only one hop plus linked rules, or does the
   first slice need bounded second-hop expansion regularly?
5. What is the exact module-manifest block shape for compendium declarations:
   a single `compendium` block, a `rulesCompendium` block, or equivalent?
6. Should rules-section summaries be required author input or allowed to be
   derived as a fallback?

## 21. Result

If Phase 1 follows this design, the platform will have:

- pack-scoped local rules retrieval that stays canonical
- normalized compendium records with stable pack-local identity
- relationship-aware retrieval without a universal graph detour
- recipe-driven play-bundle assembly for live GM use
- a clean ownership split between core contracts, module configuration, and SRD
  content

Most importantly, it will achieve that without turning the core into a D&D-only
content runtime.
