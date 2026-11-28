# Current State

## Summary

`codex-dm` now has a completed platform layer and a focused first
`dnd5e-basic` module slice.

The platform-readiness epics are done. The first real D&D system module now
exists as a narrow SRD-backed slice rather than a broad D&D implementation.

The repo is therefore in this state:

- platform: ready
- first serious game module: focused level 1-3 `dnd5e-basic@1.0.0` slice
- architecture stance: still system-agnostic

## What The App Can Do Right Now

### Live GM Runtime

- run a persistent live GM session through Codex SDK
- work in either `codex_subscription` or `openai_api` mode
- keep durable campaign and session state in SQLite
- recover recap, scene state, checkpoints, event history, and audit state after restart
- build a bounded GM context packet with:
  - rules
  - scene framing
  - cadence state
  - narrative state
  - party summaries
  - recap
  - recent dialogue
  - engine policy
  - policy summary

### Campaign And Prompting

- pin each campaign to exactly one `systemModuleId@version`
- load versioned campaign policy files from disk
- layer prompt fragments in this order:
  - campaign override
  - module locale
  - module default locale
- draft a local campaign from a theme and promote it into canon
- keep prompt, policy, and locale decisions outside hardcoded TypeScript

### Character Runtime

- store campaign-bound characters with module-owned sheets
- store canonical advancement facts on module-owned sheets and rebuild typed
  derived actor outputs through module-selected providers
- support prompt-assisted character creation
- import reusable library characters into a campaign as independent instances
- export the first campaign character to YAML
- reload edited YAML back into canonical runtime state
- reconcile runtime resource/effect state after character reload

### Owned Collections And Encounter Entities

- store canonical owned item instances with quantity, location, assignment, and
  module-owned mutable state
- store canonical prepared power state separately from granted access
- expose GM-facing inventory and power-state reads from runtime-owned
  collections joined with pack-scoped compendium refs
- instantiate authored blueprints into light encounter entities with stable
  source refs, summaries, and auditable runtime mutations
- route shared mechanics hooks through explicit runtime subjects for:
  - characters
  - encounter entities

### Deterministic Mechanics

- resolve checks, saves, attacks, and contests
- support:
  - rolled
  - hidden roll
  - passive
  - auto-resolution
- attach visibility metadata to mechanical decisions
- represent minimal result classification such as:
  - success
  - failure
  - success_with_cost

### Resources, Effects, And Recovery

- project live resources into dedicated runtime tables
- apply, remove, supersede, and expire effects durably
- support effect durations using:
  - elapsed time
  - step counts
  - until-recovery
  - indefinite
- evaluate expiry from explicit progression contexts
- apply module-defined recoveries to resource/effect state

### Combat, Time, And Cadence

- store authoritative progression records for combat and time advancement: each session's combat is an event-sourced aggregate replayed from them
- project current combat/time state into cadence read models, in the same transaction as each change
- support:
  - encounter roster
  - initiative order
  - turn/round lifecycle
  - action-slot state
  - elapsed time counters
  - travel pace
  - rest windows
- keep cadence state separate from narrative `SceneState`

### Narrative State

- store campaign-valid narrative refs for:
  - `npc`
  - `location`
- resolve `character` and `campaign` refs through existing runtime state
- persist three distinct narrative record types:
  - relationships
  - consequences
  - threads
- track promotion state such as:
  - `none`
  - `gm_context`
  - `mechanical_candidate`
- guard each record's lifecycle: once a record reaches a terminal status, its status never changes again (promotion still can), a record cannot replace itself, an existing relationship keeps its visibility and promotion, and a retired ref is not registered again
- project bounded narrative context into the GM packet
- record explicit narrative influence links for later audit/explanation

### Policy And Audit

- keep policy versioned and file-backed
- support policy lifecycle commands:
  - `/policy show`
  - `/policy diff`
  - `/policy set`
  - `/policy activate`
- keep turn ids linked to active policy versions
- persist hidden mechanics with visibility values:
  - `public`
  - `gm_hidden`
  - `owner_audit`
  - `reveal_later`
- support owner-facing inspection with:
  - `/audit`
  - `/explain-turn <turn-id|latest>`

### Rules And Modules

- load versioned system modules from `systems/<system-id>/<version>/`
- validate module structure and cross-file integrity
- allow optional explicit `capabilities.families` declarations in module manifests
- approved Phase 1 capability family ids are:
  - `rules_compendium_access`
  - `advancement_derived_actor_state`
  - `owned_runtime_collections`
  - `entity_instantiation`
- load enriched rules-section documents from system modules
- validate optional normalized compendium bundles declared in `module.yaml`
- index module rules sections and compendium records into SQLite
- scope rules and compendium retrieval to the active module pack
- expose deterministic compendium lookup, search, relationship traversal, and play-bundle assembly through the GM runtime
- support optional module seams for:
  - resolution
  - cadence
  - narrative definitions
- keep `templates/characters/` as starter character imports, separate from any future runtime entity blueprints

### Module Authoring Support

- run author-facing validation with `npm run module:check -- <system-id>[@<version>]`
- validate authoring-only `examples/` against real shipped runtime primitives
- ship:
  - a minimal smoke pack: `systems/example-fantasy/0.2.0/`
  - a richer reference pack: `systems/reference-adventure/0.1.0/`
  - a focused SRD-backed D&D slice: `systems/dnd5e-basic/1.0.0/`

### D&D Basic Slice

`systems/dnd5e-basic/1.0.0/` is the first focused playable module slice. It
supports Fighter and Cleric characters from levels 1-3, a bounded set of
species/backgrounds, starter equipment, selected Cleric and origin spells,
starter monsters, runtime mechanics definitions, starter character templates,
and authoring-only proof examples.

It is not a complete D&D game. It does not include the full SRD, broad class or
species coverage, full condition automation, full spellcasting edge cases,
attunement, charges, rich containers, or a runtime adventure/campaign artifact
model.

Phase 1 still needs manual live-play proof through the GM runtime before this
slice should be treated as fully play-validated.

## Operator-Facing Commands

In the live REPL, the app currently supports:

- `/systems`
- `/campaign`
- `/campaign list`
- `/campaign create`
- `/campaign resume <campaign-id>`
- `/campaign end-session`
- `/campaign status`
- `/campaign draft <theme>`
- `/character list`
- `/character import <template-id>`
  Imports a system-owned starter template from `systems/<id>/<version>/templates/characters/` or a user library template from runtime storage.
- `/character create <prompt>`
- `/character choose <option-id>`
- `/character export`
- `/character reload`
- `/rules <query>`
- `/checkpoint <label>`
- `/policy show`
- `/policy diff <from> <to>`
- `/policy set <path> <value>`
- `/policy activate <version>`
- `/audit`
- `/explain-turn <turn-id|latest>`
- `/quit`

## Important Current Limits

The platform is ready and the repo contains a focused first D&D rules/content
module slice, but not a full D&D game.

What is still missing:

- broader D&D classes, species, backgrounds, items, spells, monsters, and
  progression data outside the focused level 1-3 slice
- manual live-play proof through the GM runtime
- broader D&D-specific long-tail semantics such as spellbook-style casting,
  attunement, charges, containers, and richer loot handling
- full automated condition modifier behavior
- vector retrieval
- hybrid/plugin module execution
- cloud sync or multi-user product layers

## Immediate Next Steps

The next work should be validation and live-play proof for the focused
`dnd5e-basic` slice, not another generic platform foundation epic.

Recommended order:

1. run final module validation for `dnd5e-basic@1.0.0`
2. run manual live-play proof scenarios through the GM runtime
3. record any gaps as focused follow-up issues rather than expanding Phase 1
   into a broad D&D implementation
4. keep the proof boundary clear:
   - `npm run module:check -- dnd5e-basic@1.0.0`
   - authoring-only `examples/`
   - manual GM runtime play proof

## After The First D&D Module

Once the first playable D&D slice exists, the next likely work is:

1. starter play validation with sample characters, encounters, rests, and spells
2. content expansion for more monsters, spells, items, and edge cases
3. broader D&D semantics such as spellbooks, known-spell classes, attunement,
   charges, and containers
4. UX polish for commands, audit readability, and authoring ergonomics
5. docs refresh to reflect the real D&D module scope and limits

## Where To Start In A Fresh Session

Read in this order:

1. `CLAUDE.md` (`AGENTS.md` is a symlink to it)
2. `README.md`
3. `docs/architecture/overview.md`
4. `docs/architecture/invariants.md`
5. `docs/current-state.md`
6. `docs/roadmap.md`
