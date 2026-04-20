# D&D SRD And Campaign Roadmap: Phases And Epics

Date: 2026-04-20
Status: Draft

## Purpose

This document is the phase-and-epic companion to
`docs/dnd-srd-and-campaign-strategy.md`.

It intentionally omits task breakdowns.

In this roadmap:

- a `phase` is a product milestone or delivery stage
- an `epic` is a major workstream inside a phase

## Phase 1: First Playable SRD Module

Goal:

- ship the first real SRD-based D&D module without turning the platform core
  into a D&D-specific runtime

Epics:

- `Platform capability model`
  define the bounded capability families the core platform will support for
  system mechanics
- `Rules and compendium foundation`
  establish normalized rules, compendium shapes, and retrieval surfaces for live
  play
- `Derived values and progression`
  support D&D character math and advancement through bounded platform seams
- `Inventory, powers, and creatures runtime support`
  add the generic runtime support needed for item state, spell or power access,
  and creature instantiation
- `First dnd5e-basic module slice`
  author the first narrow but real playable D&D SRD module
- `Validation and live-play proof`
  prove the slice works through module validation and actual GM runtime use

Parallelism:

- `Platform capability model` is the main Phase 1 critical-path epic.
- `Rules and compendium foundation` can begin in parallel with `Platform
  capability model`, but it should not finalize contracts that contradict the
  chosen capability seams.
- `Derived values and progression` and `Inventory, powers, and creatures runtime
  support` can run in parallel once the capability model is stable enough.
- `First dnd5e-basic module slice` can progress in parallel with those runtime
  epics once the relevant contracts are settled for the supported slice.
- `Validation and live-play proof` should run continuously, but it becomes a
  true gate only after the first module slice and runtime seams are in place.

Critical path:

- `Platform capability model`
- `Derived values and progression`
- `First dnd5e-basic module slice`
- `Validation and live-play proof`

Recommended order:

1. `Platform capability model`
2. `Rules and compendium foundation`
3. `Derived values and progression`
4. `Inventory, powers, and creatures runtime support`
5. `First dnd5e-basic module slice`
6. `Validation and live-play proof`

Ordering note:

- `Rules and compendium foundation` can overlap with `Platform capability
  model`.
- `Derived values and progression` can overlap with `Inventory, powers, and
  creatures runtime support`.
- `First dnd5e-basic module slice` can start before both runtime epics are
  fully finished, as long as the slice contracts are already stable.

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
3. `Phase 3` adds import by normalizing outside material into the same authored
   setting and campaign model.

Within a phase, multiple epics can run in parallel.

Across phases, the safest rule is:

- later phases may start design work early
- delivery claims should still be treated as sequential milestones
- Phase 2 should not force a redesign of Phase 1 capability seams
- Phase 3 should converge on the Phase 2 setting and campaign model rather than
  inventing a separate import-only shape

## Design Rule

Across all phases:

- the platform core stays system-agnostic
- the platform adds bounded capability families where reuse is credible
- D&D remains the first strong implementation of those capabilities
- setting and campaign authoring converge into reusable authored content layers
- setting and campaign import converge into those same authored content layers
