# 5e SRD And Campaign Roadmap: Phases And Epics

Date: 2026-04-24
Status: Active

## Purpose

This document is the phase-and-epic companion to
`docs/srd-and-campaign-strategy.md`.

It intentionally omits task breakdowns.

In this roadmap:

- a `phase` is a product milestone or delivery stage
- an `epic` is a major workstream inside a phase

## Phase 1: First Playable SRD Module

Goal:

- ship the first real SRD-based 5e module without turning the platform core
  into a 5e-specific runtime

Current status:

- completed on `main`: `Platform capability model`, `Rules and compendium
foundation`, `Derived values and progression`, `Inventory, powers, and
creatures runtime support`
- complete: focused level 1-3 `First srd5e-basic module slice` with module
  validation and authoring-only examples
- remaining in Phase 1: `Validation and live-play proof`

Epics:

- `Platform capability model` `complete`
  define the bounded capability families the core platform will support for
  system mechanics
- `Rules and compendium foundation` `complete`
  establish normalized rules, compendium shapes, and retrieval surfaces for live
  play
- `Derived values and progression` `complete`
  support 5e character math and advancement through bounded platform seams
- `Inventory, powers, and creatures runtime support` `complete`
  add the generic runtime support needed for item state, spell or power access,
  and creature instantiation
- `First srd5e-basic module slice` `complete`
  author the first narrow but real playable 5e SRD module
- `Validation and live-play proof`
  prove the slice works through module validation and actual GM runtime use

Parallelism:

- the four Phase 1 platform/runtime epics are already complete on `main`
- `First srd5e-basic module slice` now has a concrete authored module:
  `systems/srd5e-basic/1.0.0/`
- `Validation and live-play proof` is the remaining final gate for the first
  supported slice

Critical path:

- completed critical-path work: `Platform capability model`, `Derived values
and progression`, `Inventory, powers, and creatures runtime support`
- remaining critical-path work: `Validation and live-play proof`

Recommended order:

1. `Platform capability model` `complete`
2. `Rules and compendium foundation` `complete`
3. `Derived values and progression` `complete`
4. `Inventory, powers, and creatures runtime support` `complete`
5. `First srd5e-basic module slice` `complete`
6. `Validation and live-play proof`

Ordering note:

- the four Phase 1 platform/runtime epics are already finished on `main`
- `First srd5e-basic module slice` is a focused level 1-3 proof, not a complete
  5e game
- validation should now focus on actual GM runtime use and avoid turning Phase 1
  into broad SRD expansion

Current `srd5e-basic@1.0.0` slice:

- supports Fighter and Cleric through level 3
- supports Champion and Life Domain
- supports Human, Dwarf, Halfling, and Orc
- supports Acolyte, Criminal, Sage, and Soldier
- ships bounded spell, item, creature, resource, effect, resolution, combat and
  time, template, and authoring-example data
- keeps the named starter proof in `examples/` as authoring/checklist material,
  not runtime campaign data

Still deferred from Phase 1:

- full SRD class/species/spell/item/monster coverage
- full automated condition modifier semantics
- spellbook or known-spell class complexity
- attunement, charges, containers, and rich loot semantics
- runtime starter campaign/adventure artifact modeling
- manual live-play completion if it has not been performed yet

## Phase 2: Rich AI-Assisted Campaign Building And Play

Goal:

- let users build reusable settings and story-rich campaigns locally with AI
  help and run them from durable authored artifacts

Epics:

- `Setting/world layer`
  define reusable setting packs that can be shared by multiple campaigns
- `Campaign artifact model`
  define the durable shape for campaign-specific prep content such as arcs,
  local NPC agendas, encounters, secrets, and outlines
- `AI-assisted setting and campaign authoring`
  support creation and revision of setting packs and campaign artifacts with AI
  help
- `Setting and campaign storage and indexing`
  make authored setting and campaign content durable, queryable, and retrievable
- `Runtime setting and campaign context assembly`
  bring relevant setting and campaign artifacts into GM context without flooding
  every turn
- `GM prep and reference surfaces`
  provide strong authored packets for settings, locations, NPCs, encounters,
  and current arc state
- `Narrative and canon integration`
  preserve the boundary between authored setting facts, authored campaign prep,
  emergent outcomes, and durable narrative state

Parallelism:

- `Setting/world layer` and `Campaign artifact model` form the main Phase 2
  critical-path architecture work.
- `Setting and campaign storage and indexing` can run in parallel with
  `AI-assisted setting and campaign authoring` once the model boundaries are
  stable enough.
- `Runtime setting and campaign context assembly` can run in parallel with `GM
prep and reference surfaces` once storage and retrieval contracts are clear.
- `Narrative and canon integration` can advance in parallel with runtime
  context work, but it should follow the approved artifact boundaries rather
  than inventing a second setting or campaign model.

Critical path:

- `Setting/world layer`
- `Campaign artifact model`
- `Setting and campaign storage and indexing`
- `Runtime setting and campaign context assembly`
- `Narrative and canon integration`

Recommended order:

1. `Setting/world layer`
2. `Campaign artifact model`
3. `Setting and campaign storage and indexing`
4. `AI-assisted setting and campaign authoring`
5. `Runtime setting and campaign context assembly`
6. `GM prep and reference surfaces`
7. `Narrative and canon integration`

Ordering note:

- `Setting/world layer` and `Campaign artifact model` can overlap, but they
  must agree on the world-pack plus campaign-overlay model.
- `AI-assisted setting and campaign authoring` can overlap with `Setting and
campaign storage and indexing` once the artifact models are stable.
- `Runtime setting and campaign context assembly` can overlap with `GM prep and
reference surfaces`.
- `Narrative and canon integration` should start early enough to shape the
  boundaries, even if it finishes later in the phase.

## Phase 2.5: 5e Module Expansion

Goal:

- expand `srd5e-basic` from the first focused playable slice toward a much wider
  slice compatible with fifth edition without stalling campaign architecture or
  import work

Epics:

- `Expanded player-option coverage`
  add more classes, subclasses, species, backgrounds, feats, and level-range
  support beyond the first focused slice
- `Full spellcasting models`
  support deferred spellcasting semantics such as spellbooks, known-spell
  classes, ritual handling, and broader granted-versus-prepared flows
- `Richer item and inventory semantics`
  add deferred item mechanics such as attunement, charges, containers,
  item-granted powers, and richer loot state
- `Broader creature and content coverage`
  expand monsters, spells, items, features, and GM-ready module content beyond
  the first proof set
- `Rules automation depth`
  deepen deferred 5e-specific automation such as condition semantics and other
  mechanics that currently still rely on bounded GM rulings
- `Compatibility validation and live-play hardening`
  prove broader 5e slices through module validation, examples, and repeated
  live-play use

Parallelism:

- `Expanded player-option coverage` and `Broader creature and content coverage`
  can run in parallel once the supporting spellcasting and inventory boundaries
  are clear enough.
- `Full spellcasting models` and `Richer item and inventory semantics` are the
  main mechanics-heavy workstreams and can overlap when they do not redefine
  the same runtime seams.
- `Rules automation depth` can advance in parallel with content expansion, but
  it should follow the concrete needs of supported slices rather than trying to
  automate the full game spec at once.
- `Compatibility validation and live-play hardening` should run continuously
  alongside the rest of the phase and become the gate for stronger claims of
  being compatible with fifth edition.

Critical path:

- `Full spellcasting models`
- `Expanded player-option coverage`
- `Richer item and inventory semantics`
- `Compatibility validation and live-play hardening`

Recommended order:

1. `Full spellcasting models`
2. `Expanded player-option coverage`
3. `Richer item and inventory semantics`
4. `Broader creature and content coverage`
5. `Rules automation depth`
6. `Compatibility validation and live-play hardening`

Ordering note:

- this phase should begin only after the core Phase 2 architecture work for
  `Setting/world layer` and `Campaign artifact model` is stable enough
- this phase is intentionally placed before import so richer 5e content can
  converge on the authored setting-and-campaign model before Phase 3 starts
- this phase should expand the 5e module, not redesign the completed Phase 1
  capability seams unless real usage proves a seam is insufficient

## Phase 3: Text-First Campaign Import

Goal:

- let users import written setting or campaign material into the same local
  authored shape used by AI-authored or hand-authored settings and campaigns

Epics:

- `Import workspace`
  create the isolated staging area for imported source material and its
  intermediate outputs
- `Text ingestion and segmentation`
  ingest source files, extract text, and segment content into attributable units
- `Import classification and normalization`
  classify imported material and convert it into draft setting or campaign
  artifacts
- `Attribution and review flow`
  keep source traceability and require human review before activation
- `Artifact promotion into settings and live campaigns`
  promote accepted imported artifacts into reusable settings and the durable
  campaign layer
- `Runtime convergence`
  ensure imported settings and campaigns behave the same way as locally
  authored settings and campaigns at runtime

Parallelism:

- `Import workspace` and `Text ingestion and segmentation` can run in parallel
  early in the phase.
- `Import classification and normalization` can begin once ingestion outputs and
  setting and campaign artifact targets are stable enough.
- `Attribution and review flow` can run in parallel with normalization once the
  import artifact shape is understood.
- `Artifact promotion into settings and live campaigns` and `Runtime
convergence` should be treated as later-phase epics because they depend on
  accepted imported artifact shapes and existing campaign-runtime behavior.

Critical path:

- `Import workspace`
- `Text ingestion and segmentation`
- `Import classification and normalization`
- `Artifact promotion into settings and live campaigns`
- `Runtime convergence`

Recommended order:

1. `Import workspace`
2. `Text ingestion and segmentation`
3. `Import classification and normalization`
4. `Attribution and review flow`
5. `Artifact promotion into settings and live campaigns`
6. `Runtime convergence`

Ordering note:

- `Import workspace` and `Text ingestion and segmentation` can begin close
  together.
- `Attribution and review flow` can overlap with `Import classification and
normalization`.
- `Runtime convergence` should be treated as the final epic because it proves
  imported artifacts behave like normal setting and campaign artifacts at
  runtime.

## Ordering Rule

The phases should be treated as sequential milestones:

1. `Phase 1` proves the platform can run a real SRD-based game.
2. `Phase 2` turns campaign creation and play into a richer authored product.
3. `Phase 2.5` expands 5e module depth after the campaign/world model is
   stable enough to guide richer support.
4. `Phase 3` adds import by normalizing outside material into the same authored
   setting and campaign model.

Within a phase, multiple epics can run in parallel.

Across phases, the safest rule is:

- later phases may start design work early
- delivery claims should still be treated as sequential milestones
- Phase 2 should not force a redesign of Phase 1 capability seams
- Phase 2.5 should consume the Phase 2 setting-and-campaign model rather than
  inventing a separate 5e-only prep model
- Phase 3 should converge on the Phase 2 setting and campaign model rather than
  inventing a separate import-only shape

## Design Rule

Across all phases:

- the platform core stays system-agnostic
- the platform adds bounded capability families where reuse is credible
- 5e remains the first strong implementation of those capabilities
- setting and campaign authoring converge into reusable authored content layers
- setting and campaign import converge into those same authored content layers
