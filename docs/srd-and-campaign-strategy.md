# Storywarden System-Agnostic Platform Strategy With 5e SRD First, Campaign Authoring, And Text-First Import

Date: 2026-04-20
Status: Draft approved in conversation, written for review

## 1. Summary

This document defines one comprehensive strategy for taking Storywarden from:

- a finished system-agnostic platform

to:

- a first playable 5e SRD-based system module
- a richer campaign-authoring product that still uses one inventive AI GM
- a future text-first campaign import workflow

The approved direction is:

- keep one authoritative AI GM for narration, pacing, and invention
- keep deterministic mechanics, durable state, and auditability in local tools
- keep the core platform system-agnostic
- treat 5e as the first major realization of generic platform capabilities,
  not as the shape of the core runtime
- treat SRD mechanics, campaign content, and imported source material as three
  separate layers
- give the GM fast, pack-scoped access to rules and authored content instead of
  relying on raw long-context recall
- make campaign creation a first-class authoring workflow rather than a thin
  `/campaign draft <theme>` seed generator
- support importing existing campaigns by normalizing text sources into local,
  inspectable campaign artifacts rather than chatting over raw source files at
  runtime

This strategy is phased:

- Phase 1: first playable SRD module
- Phase 2: rich AI-assisted campaign building and story-rich runtime support
- Phase 2.5: broader 5e module expansion on top of the Phase 2 artifact model
- Phase 3: text-first campaign import and normalization

## 2. Product Intent

### Primary goals

- Run a serious game compatible with fifth edition on top of the existing platform.
- Preserve the repo's system-agnostic core rather than turning the runtime into
  a 5e engine.
- Preserve the repo's hard mechanics-vs-storytelling boundary.
- Keep the AI GM inventive, clever, and adaptive during play.
- Ground that inventiveness in structured local rules and campaign data.
- Let users either:
  - build campaigns from scratch with AI help
  - or later import existing written campaigns into the same runtime

### Quality bar

The end state should feel like:

- one strong DM voice
- fast and confident rules support during play
- durable and inspectable campaign continuity
- high creative flexibility without silent mechanical drift

### Non-goals for this strategy

- Supporting executable plugin or hybrid modules in this phase
- Designing VTT or marketplace import in the first import phase
- Replacing the AI GM with a fully scripted adventure runner
- Treating raw SRD markdown as a directly runnable module format

## 3. Current Fit

The current platform already covers a large part of the target architecture.

### What already exists and is directly reusable

- pinned system modules
- a declarative module contract for system-owned rules, schemas, prompts, and
  examples
- file-backed prompts and campaign policy
- pack-scoped rules indexing and lookup
- deterministic resolution for checks, saves, attacks, and contests
- hidden-roll, passive, and auto-resolution paths
- persistent resources, effects, recoveries, combat, and time state
- narrative refs, relationships, consequences, threads, and influence audit
- persistent session recap, event log, and owner audit/explanation

This means the platform is already capable of hosting:

- 5e-style d20 tests
- hidden and passive information handling
- rest and time-driven attrition
- bounded narrative context
- one AI GM on top of deterministic mechanics

### What is still missing for the target product

- a real 5e SRD module
- authored 5e content for the supported slice
- broader 5e-specific spellbook or known-spell authoring support beyond the
  first slice
- richer setting and campaign authoring artifacts beyond a seed premise
- a retrieval strategy that serves both rules and campaign prep efficiently
- a text-first import and normalization pipeline

## 4. Core Product And Architecture Decisions

### 4.1 Keep four layers separate

The target product should separate:

- `system layer`
  SRD mechanics, compendia, schemas, prompts, and deterministic data
- `setting or world layer`
  reusable authored lore packs such as settings, regions, factions, gods,
  cultures, history, baseline NPCs, and baseline locations
- `campaign layer`
  campaign-specific premise, arcs, local NPC agendas, local encounters,
  campaign secrets, campaign overlays, and authored prep
- `runtime layer`
  live scene, current party state, combat/time state, narrative consequences,
  recap, and event history

This separation is mandatory.

If those layers blur together, the system becomes hard to validate, import,
edit, and audit.

### 4.2 Keep a generic core plus bounded capability families

The platform should not choose either extreme:

- `universal generic modeling for everything`
  this tends to produce weak abstractions that fit no real game well
- `arbitrary custom runtime logic inside each system module`
  this breaks containment, weakens auditability, and turns every system into a
  fork of the app

Recommended direction:

- the core runtime stays system-agnostic
- the core owns persistence, audit, retrieval, context assembly, import
  workflow, and deterministic tool plumbing
- the platform exposes a small set of bounded capability families for mechanics
- each system module selects and configures the capability families it needs

In practice, Phase 1 has now converged on four bounded capability families:

- `rules_compendium_access`
- `advancement_derived_actor_state`
- `owned_runtime_collections`
- `entity_instantiation`

This keeps the runtime generic while still allowing real system-specific
behavior.

5e should be the first serious consumer of that model, not the justification
for hardcoding 5e concepts into the core.

### 4.3 Keep the AI GM authoritative for creativity, not for source of truth

The AI GM should continue to own:

- narration
- NPC voice
- pacing
- improvisation
- consequence framing
- adaptation to player choices

The AI GM should not become the hidden source of truth for:

- rules text
- character build facts
- item data
- encounter definitions
- imported campaign structure
- canonical campaign facts

### 4.4 Retrieval should use normalized local artifacts, not raw documents

At runtime, the GM should not depend on:

- rereading a whole SRD chapter
- rereading a whole imported adventure PDF
- vague memory of prior turns

Instead, the runtime should consume:

- normalized rules records
- normalized compendium records
- normalized setting artifacts
- normalized campaign artifacts
- bounded narrative state
- recent recap/dialogue

### 4.5 Import is normalization, not perpetual raw-file chat

Text-first import should produce local authored artifacts that the runtime can
use in the same way as AI-generated settings and campaigns.

Imported campaigns should become:

- inspectable
- editable
- attributable to source passages
- reusable across sessions

They should not remain a pile of opaque chunks that only the model can decode.

### 4.6 Use model familiarity for soft narration, local data for hard canon

In early phases, the AI GM can rely on general model familiarity for soft
narration such as:

- atmosphere
- incidental scene dressing
- generic fantasy description
- moment-to-moment flavor for creatures, travel, and environments

That is acceptable as long as it does not become hidden durable canon.

Anything that must remain true across sessions should become local data, for
example:

- named NPC backstories
- location truths
- faction history
- campaign secrets
- recurring setting facts
- any lore the players may later rely on or challenge

Recommended rule:

- if it is scene dressing, the AI may improvise it
- if it is important enough to stay true later, store it

### 4.7 Treat worlds and settings as reusable setting-layer content by default

In 5e terms, a "world" usually means a published campaign setting, a homebrew
setting, or another authored setting frame.

For this platform, worlds should usually live in a reusable `setting or world
layer`, not in the mechanical system layer and not only inside one campaign.

Recommended split:

- `system layer`
  mechanics, compendium structure, rules text, and only minimal reusable flavor
- `setting or world layer`
  reusable world or setting facts, factions, regions, gods, history, cultures,
  major baseline NPCs, and baseline lore
- `campaign layer`
  one specific story in that setting, including campaign-specific additions,
  overrides, reveals, and active prep
- `runtime layer`
  what becomes true in the current campaign through actual play

Recommended rule:

- a campaign should reference a setting or world pack
- it should not treat the shared setting pack as mutable campaign state

The practical model is:

- `world pack`
  reusable setting content shared by many campaigns
- `campaign overlay`
  campaign-specific additions, overrides, and reveals
- `runtime canon`
  what became true through actual play in one campaign timeline

This keeps worlds reusable without making them part of the mechanical system
layer.

## 5. Platform-Generic Capabilities And 5e-Specific Realization

The strategy should separate:

- `platform-generic capabilities`
  reusable runtime seams the platform can support for many systems
- `5e-specific realization`
  the concrete way `srd5e-basic` uses those capabilities

The following split is recommended.

### 5.1 Platform-generic capabilities

These should remain system-agnostic:

- deterministic resolution tooling
- derived-value compilation as a concept
- progression and advancement as a concept
- inventory and item ownership as a concept
- powers or ability-access modeling as a concept
- creature compendium storage and runtime instantiation
- rules and compendium retrieval
- setting and campaign artifact authoring and indexing
- import workspace and attribution
- runtime context assembly

### 5.2 5e-specific realization of those capabilities

These belong in the 5e module layer or in a 5e-targeted capability provider:

- class and subclass progression
- species, feats, and background data
- proficiency, expertise, and 5e-specific derived formulas
- spell slots, prepared spells, ritual casting, and spellbooks
- attunement, charges, ammunition, and 5e item semantics
- monster stat blocks, CR-oriented filtering, and SRD creature tags
- 5e spell, item, and feature compendium content
- 5e rules bundles for attacks, rests, concentration, and spellcasting

### 5.3 Design rule

When a 5e need appears, the platform should first ask:

- is this a reusable capability family that other systems could also use

If yes:

- add or refine the generic capability seam in the platform

If no:

- keep it inside the 5e module data model or a 5e-targeted capability
  provider

This prevents the platform from becoming secretly 5e-shaped while still
allowing strong support for the first shipped system.

## 6. Target End State

The desired end state is a local product where a campaign can be created in
three ways:

1. `from scratch by the user`
2. `from scratch with AI help`
3. `from imported text material`

In all three paths, the result should converge into the same local campaign
shape:

- campaign metadata
- pinned system module
- selected setting or world pack when used
- policy and prompt overrides
- setting artifacts
- campaign artifacts
- indexed rules and authored content
- runtime state
- narrative state
- recap and event history

The AI GM should then run that campaign using:

- deterministic mechanics tools
- fast local rules retrieval
- fast local setting retrieval
- fast local campaign retrieval
- bounded scene and narrative context

## 7. What Is Required To Fully Implement The SRD In This Repo

The SRD markdown is a usable source base, but not a runnable module format.
The repo still needs a complete local 5e authoring layer on top of that source.

### 7.1 Required SRD data coverage

The first full SRD-capable module should normalize at least these content
families:

- core rules and glossary
- character creation rules
- classes and subclass features included in the SRD slice
- backgrounds
- species
- feats
- equipment
- weapons and armor
- spells
- magic items
- monsters
- animals and common beast stat blocks
- conditions and common rule tags

The normalized module should not treat those as one undifferentiated markdown
blob.

### 7.2 Required capability coverage for 5e

The platform should support these needs through generic seams wherever that is
credible, with 5e-specific realization layered on top:

- derived values for character and creature math
- progression and build advancement
- inventory and item state
- powers and ability access
- resource and recovery handling
- initiative and combat turn flow
- travel pace and elapsed time
- reusable creature records and instantiation

For 5e, those capabilities must cover at least:

- ability scores and modifiers
- proficiency and expertise
- AC and attack/save/DC derivation
- weapon attacks and mastery-linked DCs
- hit dice, hit points, and temporary hit points
- spell slots and spellcasting resources
- prepared and known spell lists
- class-limited feature uses
- short-rest and long-rest recovery
- concentration-like exclusive effect handling
- common creature traits and resistances
- reusable monster and animal stat blocks

### 7.3 Derived-values capability

This was one of the last missing capability seams for the first 5e module.

The platform now ships a bounded `advancement and derived actor state` seam for
canonical advancement facts plus typed derived outputs. It still does not claim
a universal derived-value engine.

The generic platform requirement is:

- let a system-specific compiler translate sheet inputs into stable derived
  runtime values

The 5e realization requires derived values such as:

- ability modifiers
- saving throw totals
- skill totals and passive scores
- AC
- spell attack bonus
- spell save DC
- weapon hit bonuses
- weapon damage bonuses
- feature-use maxima
- class-scaling breakpoints

Adopted direction:

- add a deterministic 5e-targeted provider behind the bounded platform seam
- keep canonical advancement facts in module-owned sheet state
- persist typed derived outputs through the dedicated projection path and keep
  `derivedCache` only as a compatibility mirror where needed
- keep the seam explicit so a later shared helper can replace or absorb it

The strategy should not block the first playable module on a universal engine.

### 7.4 Inventory capability

The current platform can represent resources and effects, but a real 5e module
also needs first-class item state.

The generic platform requirement is one deterministic inventory subsystem.

The 5e realization needs:

- carried items
- equipped items
- stackable quantities
- coins and currency
- ammunition
- containers when practically needed
- attunement state
- charge-bearing items
- item-granted actions or rules references

This does not require turning the core into a hardcoded 5e inventory engine.
It does require one generic deterministic inventory subsystem.

### 7.5 Powers and spellcasting capability

The current platform can host spell-related resources and effects, but not yet
the full authoring/runtime workflow needed for 5e casters.

The generic platform requirement is:

- model access to reusable powers or abilities
- separate ownership, preparation, and expendable-use semantics where needed

The 5e realization needs:

- prepared-spell lists
- known-spell lists where relevant
- spellbook-like ownership for Wizard-style preparation flows
- ritual eligibility metadata
- always-prepared spell support
- cast-at-higher-level metadata
- item-based spell access hooks

### 7.6 Creature capability

The first real 5e module must treat monsters and animals as first-class local
content, not only prose references.

The generic platform requirement is:

- store creature records separately from player-character sheets
- instantiate them cleanly into encounters and combat state
- expose them through retrieval and GM-facing summaries

The 5e realization needs:

- normalized creature stat records
- runtime instantiation path for non-player combatants
- encounter composition support
- AI-readable summaries for fast in-play use
- attribution back to source SRD sections

The platform should not require every monster to be modeled as a player-style
character sheet, but it should allow the GM tools and the combat system to work
with instantiated creatures consistently.

### 7.7 Progression capability

The first 5e module also needs an explicit progression model.

The generic platform requirement is:

- support system-defined advancement state and derived changes over time

The 5e realization needs:

- class levels
- subclass breakpoints
- multiclass-aware feature progression when supported
- level-linked resource maxima and derived-value changes

This should remain a bounded capability family rather than ad hoc code spread
through character creation, runtime state, and retrieval.

### 7.8 Validation and authoring harness

The existing `module:check` flow should remain the gate for the SRD module.
The 5e module should ship with authoring-only examples that cover:

- representative character builds
- spellcasting cases
- attack and save cases
- resource and effect cycles
- rest/recovery flows
- monster encounter flows

## 8. AI Rules Access Requirements For Gameplay

Fast rules access is a first-class product requirement, not only a data task.

### 8.1 Runtime requirement

During play, the AI GM needs fast answers to questions such as:

- what roll applies here
- what the exact spell or feature does
- what a monster trait means
- what the rest or concentration consequences are
- which exceptions override the general rule

That access must be:

- local
- pack-scoped
- attributable
- fast enough for turn-by-turn use

### 8.2 Required rules retrieval surfaces

The system should support at least these query surfaces:

- free-text rules lookup
- exact entity lookup by id or normalized name
- relationship lookup:
  - power by source list or access rule
  - feature by progression source and breakpoint
  - creature by difficulty taxonomy or tag
  - item by category or rarity-like metadata
- retrieval bundles:
  - "what matters for this power use"
  - "what matters for this attack"
  - "what matters for this recovery or rest"
  - "what matters for this feature"

For 5e, the first realization of those surfaces includes:

- spell by class list
- feature by class and level
- monster by CR or tag
- item by rarity or category

### 8.3 Recommended retrieval model

Use a layered retrieval model:

- `rules sections`
  normalized prose and glossary entries for direct quoting or explanation
- `compendium records`
  normalized records for spells, items, creatures, features, and equipment
- `play bundles`
  preassembled compact packets for runtime questions

The AI GM should usually consume:

- compact summaries first
- exact detailed text second

### 8.4 Rules-access tools the GM should eventually have

Recommended future deterministic or semi-deterministic tool surfaces:

- `lookup_rule_sections(query)`
- `get_compendium_entry(kind, id_or_name)`
- `search_compendium(kind, filters)`
- `build_play_rules_bundle(context)`

`build_play_rules_bundle` is especially important. It should gather the
minimal local rules packet needed for a concrete situation so the GM does not
have to discover everything from scratch each turn.

## 9. What Is Required For Rich AI-Assisted Campaigns

The current `/campaign draft <theme>` flow is only a seed generator. A story-rich
campaign product requires much more.

### 9.1 Setting and campaign artifact model

The repo needs first-class reusable setting artifacts and first-class
campaign-specific artifacts.

Recommended setting artifact families:

- world or setting frame
- regions
- factions
- gods, pantheons, or equivalent setting powers
- cultures and peoples
- baseline major NPCs
- baseline locations and landmarks
- history and timeline anchors

Recommended campaign artifact families:

- campaign premise
- campaign tone and themes
- active arcs
- campaign-specific factions or faction states
- campaign-specific major NPCs
- campaign-specific locations
- campaign-specific regions or travel map nodes
- quests and objectives
- encounters
- site structures such as a dungeon
- rumors
- secrets and revelations
- fronts, clocks, or pressure tracks where useful
- chapter or act outline
- reusable handout-style notes

These are not all runtime-mechanical objects. Some are reusable authored facts,
some are campaign overlays, and some can promote into narrative state.

### 9.2 Source of truth for setting and campaign artifacts

Setting and campaign artifacts should be:

- local
- editable
- versionable
- attributable

Recommended ownership split:

- files own authored world packs, campaign packages, and editable drafts
- SQLite owns indexed copies and runtime projections

### 9.3 AI-assisted authoring workflow

The product should support guided campaign creation from scratch with AI help.

Recommended workflow:

1. user chooses an existing setting pack or creates a new one
2. user defines campaign premise, tone, scope, and constraints
3. AI drafts setting and/or campaign artifacts as needed
4. user reviews and edits
5. approved artifacts are saved locally
6. runtime uses saved artifacts, not only the transient generation chat

This should support both:

- thin seeds
- and deep prep generation

### 9.4 Runtime support for story-rich play

To run a richer campaign well, the GM needs more than rules and raw recap.

The runtime should be able to retrieve bounded setting and campaign content such
as:

- current setting packet
- current arc
- active factions
- current location packet
- linked NPC packet
- unresolved secrets relevant to the scene
- encounter or site prep relevant to the current area
- recent narrative consequences and threads

The runtime should not inject the entire campaign bible into every turn.

### 9.5 Required AI tooling for campaign construction

Recommended future authoring tools or services:

- `create_setting_pack`
- `revise_setting_artifact`
- `create_campaign_package`
- `revise_campaign_artifact`
- `create_location_packet`
- `create_npc_packet`
- `create_encounter_packet`
- `link_campaign_artifacts`
- `promote_campaign_fact_to_canon`

The key requirement is that AI-generated setting and campaign content must
become durable local content, not only one model response.

## 10. What Is Required For Story-Rich Runtime Campaigns

Rich authored campaigns need a stronger runtime assembly model.

### 10.1 Context packet expansion

The runtime should eventually assemble context from six distinct sources:

- rules bundle
- scene, combat and time state
- party and live mechanical state
- narrative state
- setting artifacts relevant to the current scene or question
- campaign artifacts relevant to the current scene or question

### 10.2 Bounded retrieval policy

The retrieval layer should prefer:

- directly relevant scene-linked artifacts
- strongly linked nearby setting artifacts
- promoted or high-priority campaign artifacts
- strongly linked nearby campaign content

The runtime should avoid:

- broad campaign dumps
- duplicate repeated lore
- pulling long unused text into every turn

### 10.3 Canon and narrative promotion rules

The product should preserve the existing distinction:

- authored setting facts
- authored campaign prep
- emergent play outcomes
- durable narrative state

Recommended rule:

- imported or authored setting content starts as setting artifact data
- imported or authored campaign content starts as campaign artifact data
- live play creates recap and event history
- only explicit semantic promotion creates durable narrative state or canon

## 11. Text-First Campaign Import Strategy

The first import target should be text-first only.

Supported source examples:

- Markdown campaign notes
- adventure PDFs converted to text
- plain text outlines
- GM prep documents
- lore handbooks

### 11.1 Import is a pipeline, not one tool call

The import workflow should be staged:

1. ingest source files
2. segment and index text
3. classify sections
4. extract candidate structured facts
5. build draft setting or campaign artifacts
6. keep source attribution for every artifact
7. require review or acceptance before activation

### 11.2 Import workspace

Imported content should first land in a dedicated import workspace, not directly
in the live campaign runtime.

Recommended import stages:

- `raw`
  original files and extracted text
- `parsed`
  chunks, headings, and source references
- `draft_artifacts`
  AI-normalized campaign objects
- `accepted`
  user-approved artifacts promoted into the local setting pack or campaign
  package

### 11.3 Import targets

Text-first import should aim to recover reusable setting material and
campaign-specific material such as:

- world or setting frame
- regions and landmarks
- factions
- gods, cultures, or major history when present
- premise and synopsis
- act or chapter outline
- locations
- NPCs
- quests and hooks
- rumors
- secrets
- keyed encounters or site sections
- boxed-text-like scene descriptions when useful

Import should not try to recover every possible implicit rule or hidden GM
assumption in the first phase.

### 11.4 Attribution requirement

Every imported artifact should be able to point back to:

- source file
- source section
- source excerpt reference

This is required for:

- user trust
- review workflows
- later correction
- safer AI runtime use

### 11.5 Runtime use of imported campaigns

Once accepted, imported artifacts should become normal local setting artifacts
or campaign artifacts at runtime.

That is the key design rule that makes import worth building.

## 12. Recommended Architecture Additions

This strategy implies several new or expanded subsystems.

### 12.1 Capability model for system mechanics

Purpose:

- define which bounded mechanics families the core platform supports without
  arbitrary module code

Initial families should include:

- `resolution`
- `derived values`
- `progression`
- `inventory`
- `powers`
- `creatures`
- `compendium retrieval`

### 12.2 5e derived-values capability provider

Purpose:

- compile 5e build inputs into stable derived runtime values

### 12.3 Compendium storage and indexing

Purpose:

- hold normalized spells, items, creatures, features, and other SRD entities

### 12.4 Generic inventory and powers runtime support

Purpose:

- make item state and power access durable and queryable during play across
  systems

### 12.5 Progression capability support

Purpose:

- let systems express advancement, breakpoints, and derived changes without
  scattering logic across unrelated runtime surfaces

### 12.6 Setting and campaign artifact store

Purpose:

- hold authored and imported setting content and campaign prep in a durable,
  queryable shape

### 12.7 Import workspace and normalization pipeline

Purpose:

- safely convert text-first setting and campaign sources into local setting and
  campaign artifacts

### 12.8 Runtime content retrieval assembler

Purpose:

- build bounded play-time packets from rules, campaign artifacts, scene, party,
  combat and time, narrative state, and relevant setting content

## 13. Delivery Phases

### 13.1 Phase 1: First Playable SRD Module

### Must-have scope

- bounded capability model for the first 5e slice
- normalized 5e SRD content needed for one narrow playable slice
- 5e derived-values provider or compiler
- combat-capable creature support through a generic creature seam
- enough generic inventory and powers support for that slice
- fast pack-scoped rules and compendium retrieval
- module validation and end-to-end examples

### Minimum success claim

The repo can truthfully claim:

- it contains a real playable SRD-based 5e module
- the AI GM can run local sessions using deterministic mechanics and local rules

### Should not block Phase 1

- full campaign import
- complete SRD content coverage
- complete story-authoring suite
- universalized cross-system capability providers for every future game

### 13.2 Phase 2: Rich AI-Assisted Campaign Building And Play

### Must-have scope

- first-class reusable setting or world model
- first-class campaign artifact model
- AI-assisted setting and campaign generation and revision flows
- artifact indexing and retrieval
- richer scene-linked runtime context assembly
- stronger GM tooling for locations, NPCs, and encounters

### Minimum success claim

The repo can truthfully claim:

- users can build reusable settings and story-rich campaigns locally with AI
  help
- the AI GM can run those campaigns from durable local setting and campaign
  artifacts rather than only from premise seeds and recap

### 13.3 Phase 2.5: 5e Module Expansion

### Must-have scope

- broader class, subclass, species, background, and feat coverage
- deferred spellcasting models such as spellbooks and known-spell classes
- richer item and inventory semantics such as attunement, charges, and
  containers where they are needed for supported play
- broader spell, creature, item, and feature coverage
- deeper 5e rules automation for mechanics still handled as bounded rulings in
  the first slice
- validation and live-play proof for stronger claims of being compatible with
  fifth edition

### Minimum success claim

The repo can truthfully claim:

- `srd5e-basic` goes materially beyond the first focused level 1-3 proof
- broader play compatible with fifth edition is supported without turning the
  core runtime into a 5e-specific engine

### Should not block Phase 2.5

- text-first campaign import
- complete coverage of every published option compatible with fifth edition
- redesign of the Phase 1 capability model unless real usage proves it
  insufficient

### 13.4 Phase 3: Text-First Campaign Import

### Must-have scope

- import workspace
- text ingestion and segmentation
- AI-assisted normalization into setting and campaign artifacts
- attribution and review flow
- promotion of accepted artifacts into reusable settings and live campaigns

### Minimum success claim

The repo can truthfully claim:

- users can import written setting or campaign material from text-first sources
  into local playable settings and campaigns with reviewable normalized
  artifacts

## 14. Success Criteria By Capability

### 14.1 "Playable SRD game"

This claim requires:

- a shipped SRD-based 5e system module
- 5e mechanics implemented through bounded platform capabilities rather than
  arbitrary module runtime code
- stable character creation for the supported slice
- monsters, spells, items, and encounters in that slice
- deterministic mechanics for normal play in that slice
- local rules access fast enough for live play

### 14.2 "Rich AI-authored campaign support"

This claim requires:

- first-class setting and campaign artifact storage
- campaign generation beyond a title and synopsis
- optional reusable setting packs
- runtime retrieval of authored setting and campaign content
- durable continuity across sessions

### 14.3 "Text-first import support"

This claim requires:

- a reviewable import pipeline
- artifact attribution to sources
- accepted imports feeding the live setting and campaign runtime

## 15. Explicit Non-Goals And Deferred Work

- vector retrieval is still deferred
- text-first import does not include structured VTT or marketplace import
- plugin and hybrid modules remain deferred
- arbitrary system-module runtime code remains deferred
- the AI GM should not become a generic ingestion engine for raw documents at
  runtime
- the system should not collapse authored campaign content, narrative state, and
  runtime state into one store

## 16. Recommended Immediate Next Steps

1. Define the minimum bounded capability families needed for the first
   `srd5e-basic` slice. `complete`
2. Decide and document the 5e derived-values provider strategy. `complete`
3. Define the normalized compendium shapes needed for that slice. `complete`
4. Add the minimum generic inventory, powers, creature, and progression support
   needed by that slice. `complete`
5. Lock the exact first playable `srd5e-basic` slice. `complete`
6. Scaffold and author the first playable SRD module on top of the shipped
   capability families. `complete`: `systems/srd5e-basic/1.0.0/`
7. Validate it end to end through module checks, local sessions, and live-play
   proof scenarios. Module checks pass; live-play proof remains.
8. After that, design the setting and campaign artifact model as the foundation
   for reusable worlds, AI campaign authoring, and text-first import.

## 17. Final Recommendation

The repo should not treat "implement the SRD" and "support real campaigns" as
separate products.

The right strategy is:

- first, keep the platform generic and define a bounded capability model for
  system mechanics
- second, ship a real playable SRD module as the first strong implementation of
  those capabilities
- third, add proper setting and campaign artifact layers for reusable worlds and
  rich authored play
- fourth, add text-first import that normalizes outside material into those same
  authored content layers

That path preserves the repo's core strengths:

- one smart AI GM
- deterministic mechanics
- durable state
- explicit auditability

while creating a credible future where users can both author and import rich
campaigns for local play.
