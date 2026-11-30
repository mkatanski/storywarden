# Current State

## Summary

Storywarden has a completed platform layer and a focused first
`dnd5e-basic` module slice. (The npm package, the MCP server name, the
environment variables and the database file still carry the earlier name,
`codex-dm`.)

The platform-readiness epics are done. The first real D&D system module now
exists as a narrow SRD-backed slice rather than a broad D&D implementation.

The repo is therefore in this state:

- platform: ready
- first serious game module: focused level 1-3 `dnd5e-basic@1.0.0` slice
- architecture stance: still system-agnostic

## Platform Architecture

- an Nx workspace: the apps in `apps/` (the ink TUI, the MCP stdio server that
  an MCP client starts with no required argument, the module checker) and one
  library per bounded context in `libs/` (audit, rules, characters, combat,
  checks, campaigns, narrative, game-systems, play), plus `core`, `shared` and
  the system-specific plugins in `libs/plugins/`
- every library is a NestJS module; each app runs on a Nest application context
  of its own root module, and the runtime's object graph is built by dependency
  injection
- every context follows CQRS: writes are commands, reads are queries, the rules
  live in aggregates, entities and value objects, and each session's combat is
  an event-sourced aggregate
- persistence is Drizzle on SQLite through Node's built-in `node:sqlite`, with drizzle-kit
  migrations
- lint enforces which project may import which, and the layer rule inside each
  library

`docs/architecture/design.md` describes the code design in full, and
`docs/architecture/overview.md` the runtime shape.

## What The App Can Do Right Now

### Live GM Runtime

- run a persistent live GM session on the OpenAI Responses API (`openai_api`) or on the Claude Messages API (`anthropic_api`), with the GM's tools in the app's own process; `CODEX_DM_PROVIDER` chooses the provider and has no default, so without it the TUI stops at startup with a message that names the variable, its values and the key each needs
- in `openai_api` mode, run the GM's tools in process and keep the session's whole history client-side, sent with `store: false` and compacted by the API once it passes 200k tokens; no live API call has been made yet, only specs with a fake client
- in `anthropic_api` mode, run the GM's tools in process and keep one append-only history per session, compacted by the API once a request reaches 150k input tokens; no live API call has been made yet, only specs with a fake client
- keep durable campaign and session state in SQLite, in one data directory per
  user that the TUI and the MCP server share (`Storywarden` in the operating
  system's data folder, or the folder `CODEX_DM_DATA_DIR` names)
- recover recap, scene state, checkpoints, event history, and audit state after restart
- build a bounded GM context packet with:
  - rules
  - scene framing
  - combat and time state
  - narrative state
  - party summaries
  - recap
  - recent dialogue
  - engine policy
  - policy summary
- run the GM turn, the session opening and the wrap-up as engine operations
  that an external GM can drive: a brief (the standing instructions and the
  context packet), then a command that records the narration; in a session an
  external GM drives, a tool that writes, called outside any turn, opens an
  implicit turn, so every change still carries a turn, and a read-only tool
  opens none. The MCP server's host tools expose them (below)
- close what a stopped process left in progress when a session opens again,
  with the internal GM or an external one: a turn still in progress is marked
  failed and logs `turn_abandoned` for `/audit` and `/explain-turn`, its
  pending influences are discarded unless it recorded its response, and a
  begun opening or wrap-up gets a `session_opening_abandoned` or
  `session_wrap_up_abandoned` entry, which leaves the session open. Only the
  session's first open in a process closes anything, so opening it again in
  the same process never ends what is in progress there; two processes that
  play one session at once are not supported

### MCP Server (Host Mode)

- start with no required argument: the server opens the per-user database and
  finds the system modules of its install; `--data-file` and `--systems-root`
  override them. It never depends on the working directory, and it closes the
  database even when its host ends the process at once on `SIGTERM`, as Claude
  Desktop does
- give an MCP client's model play's host tools: list the installed systems and
  the campaigns, create a campaign (system, name, play mode) or choose one, list
  its characters and the character templates it can import (a template file that
  does not read is listed apart, naming the file), import a template, step through
  a character draft whose steps name their options, open the campaign's session
  (its open one, or its next one) and show what the connection plays; a character
  write in an open session runs in a turn too
- list every session tool from the start; one called before a session is open
  fails with an error that names `open_session`
- run the session tools on the open session as an external GM's calls: a tool
  that writes, called outside a turn, opens an implicit turn, so its events carry
  a turn, combat changes work and `record_narrative_influence` is listed
- switch campaigns within one connection, keeping each campaign's open session
  and its turn for when it is chosen again, and drop a session that ended,
  telling the model to open the next one
- play a whole session with the client's model as the GM: `open_session`
  returns the GM protocol (how to drive the session with the tools), the
  standing GM instructions (the GM contract, the module's prompts, the engine
  policy and the policy summary) and the story so far; the model narrates the
  opening (`begin_session_opening`, `record_session_opening`), begins a turn for
  each player message (`begin_turn`, which returns the session's state),
  completes it with its narration (`complete_turn`), and wraps the session up
  (`begin_session_wrap_up`, `record_session_wrap_up`), which ends it. Each step
  can fail (`fail_session_opening`, `fail_turn`, `fail_session_wrap_up`). The
  instructions arrive once, in tool results, because Claude Desktop drops a
  server's `instructions`; the server sends them too, as a copy
- continue across chats: Storywarden keeps no chat history in MCP mode, so a
  new chat picks the session up from its stored turns (recap and recent
  dialogue), and so does the TUI, on the same data directory
- draft a campaign seed from the client's model (`get_campaign_draft_brief`,
  `submit_campaign_draft`), with the reasons a wrong draft failed
- hide hidden rolls by convention only: the GM is told never to reveal hidden
  results. The server marks the text copy of a hidden check's result for the
  model only (`annotations.audience`), but sends the same result unmarked as
  structured content, which MCP gives no annotations, and a client such as
  Claude Desktop can show the player either; what Desktop shows of both copies
  is the owner's check (SW-135). Only the TUI keeps hidden rolls secret
- give the owner the TUI's owner commands as tools, for the owner's explicit
  requests: the session's audit, each entry with its turn id
  (`get_owner_audit`), a turn's explanation (`explain_turn`), the campaign
  policy (`get_campaign_policy`, `diff_campaign_policy`, `set_campaign_policy`,
  `activate_campaign_policy`) and the first character's YAML
  (`export_first_character`, `reload_first_character`); the reads and the policy
  changes open no turn, the character writes run in one
- refuse a policy change from an MCP client that lowers the campaign's kid
  safety level, by a draft or an activation: the client's model may raise it,
  and the owner lowers it in the TUI's `/policy` or the policy file; the two
  policy changes carry an explicit `destructiveHint: true`, so a client that
  acts on the explicit flag asks the player first
- ship as one self-contained bundle of about 3.5 MB that carries no AI provider
  SDK: the server runs no GM of its own, so it binds no provider adapter, and an
  end-to-end spec fails when an SDK reaches its bundle

### Campaign And Prompting

- pin each campaign to exactly one `systemModuleId@version`
- load versioned campaign policy files from disk
- layer prompt fragments in this order:
  - campaign override
  - module locale
  - module default locale
- draft a local campaign from a theme and promote it into canon. The draft is a brief (the
  instructions and the draft's JSON Schema) and a submission that checks and promotes it, so a
  model outside Storywarden can write one too, as an MCP client's model does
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
  source refs, summaries, and auditable runtime mutations; an entity belongs
  to the session that instantiated it and may exist before or without combat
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

### Combat And Time

- store authoritative progression records for combat and time advancement: each session's combat is an event-sourced aggregate replayed from them
- project current combat and time state into read models, in the same transaction as each change
- support:
  - encounter roster
  - initiative order
  - turn/round lifecycle
  - action-slot state
  - elapsed time counters
  - travel pace
  - rest windows
- keep combat and time state separate from narrative `SceneState`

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
- keep at most one active relationship of a kind between the same endpoints: after it is retired or superseded, `upsert_relationship_state` with that kind and those endpoints starts a new relationship with its own id, and the upsert leaves the ended one as it was, for the audit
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
  - `/audit`, each entry of a turn with its turn id
  - `/explain-turn <turn-id|latest>`
- serve the same policy commands and inspection to an MCP client as the owner's
  host tools, whose policy changes may raise the kid safety level but never
  lower it

### Rules And Modules

- load versioned system modules from `systems/<system-id>/<version>/`
- validate module structure and cross-file integrity
- allow optional explicit `capabilities.families` declarations in module manifests
- the approved capability family ids are:
  - `rules_compendium_access`
  - `advancement_derived_actor_state`
  - `owned_runtime_collections`
  - `entity_instantiation`
- load enriched rules-section documents from system modules
- validate optional normalized compendium bundles declared in `module.yaml`
- index module rules sections and compendium records into SQLite
- scope rules and compendium retrieval to the active module pack
- expose deterministic compendium lookup, search, relationship traversal, and play-bundle assembly through the GM runtime
- support optional module seams, each a folder of the module:
  - `resolution/` (check, save, attack and contest profiles)
  - `cadence/` (combat and time definitions)
  - `narrative/` (narrative kind definitions)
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

The slice still needs manual live-play proof through the GM runtime before it
should be treated as fully play-validated.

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
- a live call to the OpenAI or Claude API: the `openai_api` and `anthropic_api` runtimes have
  run only against fake clients so far, and since the Codex runtime was removed they are the only
  ones the TUI has
- a live proof of a session played from Claude Desktop, and what Desktop shows of a hidden
  result, whose text copy is marked for the model only and whose structured copy is not (SW-135)
- one campaign played from the TUI and an MCP client at once: the engine does not support one
  session played from two processes (SW-140 tracks a guard)
- broader D&D-specific long-tail semantics such as spellbook-style casting,
  attunement, charges, containers, and richer loot handling
- system legality rules for owned items and prepared powers, such as which slot
  an item may take or the Cleric's prepared-spell limit; only "a prepared power
  must be granted" is checked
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
3. record any gaps as focused follow-up issues rather than expanding the slice
   into a broad D&D implementation
4. keep the proof boundary clear:
   - `npm run module:check -- dnd5e-basic@1.0.0`
   - authoring-only `examples/`
   - manual GM runtime play proof

## After The Slice Is Play-Validated

Once live play has proven the `dnd5e-basic` slice, the next likely work is:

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
5. `docs/architecture/design.md`
6. `docs/current-state.md`
7. `docs/roadmap.md`

Before changing code, load the repo skills in `.claude/skills/`:
`storywarden-architecture` (where code goes and the rules it follows), `nestjs`
and `nx`.
