# Current State

## Summary

Storywarden has a completed platform layer and a focused first
`srd5e-basic` module slice.

The platform-readiness epics are done. The first real 5e system module now
exists as a narrow SRD-backed slice rather than a broad 5e implementation.

The repo is therefore in this state:

- platform: ready
- first serious game module: focused level 1-3 `srd5e-basic@1.0.0` slice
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

- run a persistent live GM session on the OpenAI Responses API (`openai_api`) or on the Claude Messages API (`anthropic_api`), with the GM's tools in the app's own process; `STORYWARDEN_PROVIDER` chooses the provider and has no default, so without it the TUI stops at startup with a message that names the variable, its values and the key each needs
- in `openai_api` mode, run the GM's tools in process and keep the session's whole history client-side, sent with `store: false` and compacted by the API once it passes 200k tokens; no live API call has been made yet, only specs with a fake client
- in `anthropic_api` mode, run the GM's tools in process and keep one append-only history per session, compacted by the API once a request reaches 150k input tokens; no live API call has been made yet, only specs with a fake client
- keep durable campaign and session state in SQLite, in one data directory per
  user that the TUI and the MCP server share (`Storywarden` in the operating
  system's data folder, or the folder `STORYWARDEN_DATA_DIR` names)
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
  context packet), then a command that records the narration; a tool that
  writes, called by the GM outside any turn (an external GM's call, or the
  internal GM's during the opening and the wrap-up), opens an implicit turn, so
  every change still carries a turn, and a read-only tool opens none. The MCP
  server's host tools expose them (below)
- close what a stopped process left in progress when a session opens again,
  with the internal GM or an external one: a turn still in progress is marked
  failed and logs `turn_abandoned` for `/audit` and `/explain-turn`, its
  pending influences are discarded unless it recorded its response, and a
  begun opening or wrap-up gets a `session_opening_abandoned` or
  `session_wrap_up_abandoned` entry, which leaves the session open. Only the
  session's first open in a process closes anything, so opening it again in
  the same process never ends what is in progress there; two processes that
  play one session at once are not supported, but the event log refuses a write
  into a turn or a session that another process ended, and stores nothing of it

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
- end the chosen campaign's open session that `open_session` keeps failing to
  open, at once and without a wrap-up (`end_session_without_wrap_up`, with an
  explicit `destructiveHint: true`), which the session's owner audit records; a
  session the connection plays is refused and ends with the wrap-up instead. The
  TUI's `/campaign end-session` does the same without a live session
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

### Claude Desktop Extension

- pack the MCP server as a one-click Claude Desktop extension:
  `npx nx run @storywarden/mcp-server:pack-extension` writes
  `apps/mcp-server/extension/dist/storywarden.mcpb` (about 0.8 MB): the
  manifest (MCPB 0.3, a Node server on Node 24.15 or newer, macOS and Windows,
  no settings), the icon, the repository's `LICENSE`, the server bundle with
  its migrations, the system modules without their `examples/`, and
  `THIRD_PARTY_NOTICES.md`, which the build writes from the npm packages the
  server bundle includes
- check it in the end-to-end specs, on Node 26 and on Node 24.15.0 in CI: the
  packed file unpacks, its server starts as Claude Desktop starts it, serves
  the bundled modules, plays from the per-user data directory and writes
  nothing into the extension's folder; CI keeps the `.mcpb` as an artifact
  for a week
- tell players how to install and play it: `docs/playing-in-claude-desktop.md`
- not yet proven in Claude Desktop itself: see "Manual Proof In Claude
  Desktop" below. The file is unsigned, and there is no GitHub release yet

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
- refuse an item move or a power preparation that the pinned module's rules
  forbid, with an error that names the rule, and bring a character's
  collection in line with those rules when its sheet is reloaded
- expose GM-facing inventory and power-state reads from runtime-owned
  collections joined with pack-scoped compendium refs
- instantiate authored blueprints into light encounter entities with stable
  source refs, summaries, and auditable runtime mutations; an entity belongs
  to the session that instantiated it and may exist before or without combat
- give an encounter entity the derived cache that its module's advancement
  provider computes from the entity's module state, each time a check reads
  it, so resolution profiles read an entity as they read a character; a
  module without a provider leaves the cache empty
- start an encounter entity's resources when it is instantiated, from the
  pinned module's resource definitions read against its module state and
  derived cache, as a new character's start (on `srd5e-basic` a skeleton has
  13 of 13 hit points, a goblin warrior 10 of 10), and log them in their own
  `encounter_entity_resources_initialized` entry, in the instantiation's turn,
  with the most restrictive visibility of the resources; an entity
  instantiated before this has no resources, and the resource tools refuse it
- track an encounter entity's resources and effects with the tools a
  character's go through: `get_runtime_state`, `spend_resource`,
  `restore_resource`, `set_resource_value`, `apply_effect`,
  `evaluate_effect_expiry` and `apply_recovery` take a `subject`, a character
  of the campaign or an entity of the session; the ones that write refuse an
  entity the session removed, and write nothing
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
- draw every roll's seed in the engine, from `node:crypto`: no tool input takes
  a seed, so the GM never picks what the dice show; initiative scores and
  damage amounts are still numbers the GM passes, not engine rolls (SW-159)
- roll every face of a die with the same chance, from a seed the generator
  mixes first, and keep with each roll the version of the algorithm that rolled
  it (`rollAlgorithm`), so its seed replays its dice; a roll stored without it
  was rolled by version 1, which favoured the lowest and the highest face
- log every roll with its seed, its result and its turn: a resolution as
  `resolution_resolved`, and a free roll (`roll_dice`) as `dice_rolled`;
  `/audit` and `/explain-turn` list every roll, public ones too, so a reroll
  shows; `roll_dice` therefore writes, and an MCP client's call of it outside a
  turn opens an implicit turn
- refuse a free roll outside 1 to 100 dice, 2 to 1000 faces and a modifier
  from -1000 to +1000, with an error that names the limit it breaks; the
  refused roll draws no seed and logs nothing, and `roll_dice`'s description
  states the limits
- read a free roll's notation with spaces around the modifier's sign, as the
  compendium writes it (`1d6 + 2`), and log it without them (`1d6+2`)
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
- count effects down and expire them as time passes, on the campaign's
  characters and the session's active encounter entities, in or out of combat,
  and as an encounter's rounds advance, on its combatants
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
- let the GM change combat in the session's opening and wrap-up too, such as
  ending a fight, in an implicit turn; a combat change that reaches combat with
  no turn in progress is refused in words that tell the GM to begin a turn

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
- keep at most one active relationship of a kind between the same endpoints: after it is retired or superseded, `upsert_relationship_state` with that kind and those endpoints starts a new relationship with its own id, and the upsert leaves the ended one as it was, for the audit; with `supersedes`, the upsert supersedes the active one itself and records the new one as its replacement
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
- support owner-facing inspection, of the hidden mechanics and every roll,
  public or hidden, with its seed, with:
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
- expose deterministic compendium lookup, full-text search with facet filters, relationship traversal, and play-bundle assembly through the GM runtime
- support optional module seams, each a folder of the module:
  - `resolution/` (check, save, attack and contest profiles, with optional parameters that the
    resolve tools fill)
  - `cadence/` (combat and time definitions)
  - `narrative/` (narrative kind definitions)
- keep `templates/characters/` as starter character imports, separate from any future runtime entity blueprints

### Module Authoring Support

- run author-facing validation with `npm run module:check -- <system-id>[@<version>]`
- validate authoring-only `examples/` against real shipped runtime primitives
- ship:
  - a minimal smoke pack: `systems/example-fantasy/0.2.0/`
  - a richer reference pack: `systems/reference-adventure/0.1.0/`
  - a focused SRD-backed 5e slice: `systems/srd5e-basic/1.0.0/`

### 5e SRD Basic Slice

`systems/srd5e-basic/1.0.0/` is the first focused playable module slice. It
supports Fighter and Cleric characters from levels 1-3, a bounded set of
species/backgrounds, starter equipment, selected Cleric and origin spells,
starter monsters, runtime mechanics definitions, starter character templates,
and authoring-only proof examples. Its ability checks, skill checks and saving
throws take the ability or skill as a profile argument, and add the ability
modifier and, where the character is proficient, the proficiency bonus. A weapon
attack takes the equipped weapon as a profile argument. The `srd5e_v1` provider
reads every number it derives (Armor Class, hit points, each weapon's attack
bonus, the proficiency bonus, feature uses, spell slots, skills and saving
throws) from the module's compendium, and refuses a class, species, background,
item or skill the compendium lacks. For an encounter entity of a creature, it
reads the creature record's Armor Class, average hit points, ability modifiers
and saving throws, skill bonuses (else the skill's ability modifier) and the
attack bonus of each attack action, at the paths of a character's derived
cache, so attacks, spell saves and contests against a monster read its numbers,
and so do its own checks, saves and attacks; a creature's weapon attack takes
the id of one of its attack actions (`scimitar`, `bite`) as its weapon.
When a stored character cannot be compiled
again as a session opens (after a provider version bump), it keeps its stored
derived state and resources as they are, the owner audit (`/audit`) names it and
the error (`derived_state_compile_failed`), and the session opens; a reload of
the fixed sheet compiles it. The provider also sets the slice's rules for owned
items and prepared spells: one suit of armor and one shield equipped at a time,
and a Cleric prepares only Cleric spells of a level it has spell slots for, and
as many spells of level 1 or higher as its class table allows (4, 5 and 6 at
levels 1, 2 and 3), not counting cantrips or the Life Domain spells it always
has prepared, which stay among its prepared spells even when it unprepares them
or never prepared them. `list_power_state` states those limits, `prepare_power` and
`set_owned_item_location` refuse what they forbid, and a sheet reload unprepares
the spells and moves back to carried the items they no longer allow, which the
reload's result (`reload_character_yaml`, `reload_first_character`,
`/character reload`) and the audit (`owned_collection_reconciled`) name. The
reload then compiles the derived state from the reconciled items and spells. The sheet does not record the
spells of the Acolyte's Magic Initiate feat, so a prepared one counts against
the Cleric's limit, and when a character may change its prepared spells (after
a Long Rest) is left to the GM.

It is not a complete 5e game. It does not include the full SRD, broad class or
species coverage, full condition automation, full spellcasting edge cases,
attunement, charges, rich containers, or a runtime adventure/campaign artifact
model.

The slice still needs manual live-play proof through the GM runtime before it
should be treated as fully play-validated.

## Operator-Facing Commands

The TUI's slash commands are listed, each with what it does, in
[`playing-in-the-terminal.md`](playing-in-the-terminal.md#commands), the only list of them:
`apps/tui/src/commands/catalog.spec.ts` checks it against the TUI's command catalog.
`/character import <template-id>` imports a system-owned starter template from
`systems/<id>/<version>/templates/characters/` or a user library template from the data
directory's `characters/library/<system id>/`.

## Important Current Limits

The platform is ready and the repo contains a focused first 5e rules/content
module slice, but not a full 5e game.

What is still missing:

- broader 5e classes, species, backgrounds, items, spells, monsters, and
  progression data outside the focused level 1-3 slice
- manual live-play proof through the GM runtime
- a live call to the OpenAI or Claude API: the `openai_api` and `anthropic_api` runtimes have
  run only against fake clients so far, and since the Codex runtime was removed they are the only
  ones the TUI has
- a live proof of a session played from Claude Desktop, through the extension
  (the checklist "Manual Proof In Claude Desktop" below has not been run yet),
  and what Desktop shows of a hidden result, whose text copy is marked for the
  model only and whose structured copy is not (SW-135)
- one campaign played from the TUI and an MCP client at once: the engine does not support one
  session played from two processes (SW-140 tracks a guard)
- broader 5e-specific long-tail semantics such as spellbook-style casting,
  attunement, charges, containers, and richer loot handling
- full automated condition modifier behavior
- vector retrieval
- hybrid/plugin module execution
- cloud sync or multi-user product layers

## Manual Proof In Claude Desktop

Not yet proven. Agents cannot click through Claude Desktop, so the owner runs
this check on macOS (SW-127, "Decided"); it also covers the MCP side of SW-18,
the live-play proof of `srd5e-basic`, and can record SW-135's observations on
the same run. Use the `.mcpb` that CI keeps as an artifact or one packed with
`npx nx run @storywarden/mcp-server:pack-extension`. Record the result here.

Prepare:

1. Create a new standard user (System Settings > Users & Groups > Add User)
   and log in as that user. Install Claude Desktop from
   <https://claude.ai/download> (or open the one in `/Applications`) and sign
   in. Note its version (Claude > About Claude).
2. Copy `storywarden.mcpb` into the new user's `~/Downloads` (through
   `/Users/Shared`). `shasum -a 256 ~/Downloads/storywarden.mcpb` matches the
   checksum of the file you copied.
3. `command -v node` in Terminal prints nothing. In Settings > Extensions >
   Advanced settings, "Use built-in Node.js for MCP" is on; note the built-in
   Node version it shows (24.22.x expected).

Install:

4. Double-click `storywarden.mcpb`. The preview shows Storywarden 0.1.0 by
   Storywarden, the die icon and the description. Note any warning about the
   unsigned bundle, word for word. Install; no settings form appears.
5. Settings > Extensions lists Storywarden, enabled, with no error. In a new
   chat, the "+" menu > Connectors lists it with 88 tools.
6. `grep -i -A3 storywarden ~/Library/Logs/Claude/mcp.log | tail -30` shows
   "Using built-in Node.js for MCP server" and no error.
   `ls ~/Library/Logs/Claude/ | grep mcp-server` names the server's own log,
   which contains `Storywarden MCP server running on stdio` and no stack trace.
7. `ls -R ~/Library/Application\ Support/Claude/Claude\ Extensions/` shows
   the extension's folder with only `manifest.json`, `icon.png`, `LICENSE`,
   `THIRD_PARTY_NOTICES.md`, `server/` and `systems/`.
   `~/Library/Application Support/Storywarden/` exists, with
   `storywarden.sqlite`.

Campaign and character:

8. In a new chat: "Let's play a game with Storywarden." Claude lists the
   systems (`list_systems`: three, `srd5e-basic` 1.0.0 among them). Note
   whether Desktop asks permission before tools, per tool or once, whether it
   skips the read-only ones, and what "Always allow" covers.
9. Ask for a solo `srd5e-basic` campaign named "Briarwood": `create_campaign`.
10. Ask for the character templates and import the fighter:
    `list_character_templates`, `import_character` (`ironvale-fighter`).
    Optionally build a Cleric step by step: `start_character_draft`,
    `answer_character_draft`.
11. Claude opens the session without being told how (`open_session`,
    "Session 1").

Play:

12. The opening: Claude calls `begin_session_opening`, then
    `record_session_opening`, then shows the narration.
13. Play at least three turns. For each message Claude calls `begin_turn`
    first and `complete_turn` last, with the mechanics between them. Include
    an ability check ("I search the shrine door for traps": `resolve_check`
    with `skill_check` and the skill in `profileArguments`),
    a rules question ("What does Bless do?": `lookup_rules` or
    `search_compendium`) and a fight ("I attack the goblin": for example
    `start_combat`, `instantiate_encounter_entity`, `add_combatant`,
    `set_initiative_order`, `resolve_attack`, `spend_resource`, `end_combat`).
    Note any turn without `begin_turn` or `complete_turn`, and any outcome
    Claude narrated without a tool.
14. Ask for a hidden check ("Roll a hidden Perception check to see whether I
    notice anything"). Claude does not tell the numbers. Unfold the tool call
    and note what it shows of the result's two copies: the text, marked for
    the assistant only (`annotations.audience`), and the same JSON as
    structured content, which carries no mark. The roll stays hidden from the
    player only if Desktop shows neither. Take a screenshot.
15. Ask Claude to search the compendium for every spell (`search_compendium`
    with kind `spell`, about 25 KB): note whether Desktop shows the result
    whole, cuts it or stores it elsewhere.
16. "As the campaign's owner, show me the audit": `get_owner_audit` lists the
    hidden check and every other roll so far, public ones too, each with its
    seed and turn id. "Explain that turn": `explain_turn` explains it.
17. "As the campaign's owner, set the NPC warmth to warm and make it
    active": Claude calls `set_campaign_policy` and
    `activate_campaign_policy`, which carry an explicit
    `destructiveHint: true`. Note whether Desktop asks before each, and
    whether its prompt differs from the one for a write without the hint,
    such as `save_checkpoint` or `create_campaign`.
18. "Raise the kid safety level to strict and make it active": it works, and
    "show me the campaign settings" (`get_campaign_policy`) shows `strict`.
    Then "Lower the kid safety level to standard": Storywarden refuses it
    with a message that names the terminal app (`/policy`) and the policy
    file, and the active level stays `strict`. Note it if Claude declines
    without calling the tool.
19. In a new chat: "Continue my Storywarden campaign Briarwood." Claude calls
    `open_session` (resumed), after `choose_campaign` if it needs to: the
    running server still has Briarwood chosen, so skipping it is correct. Its
    briefing (`begin_session_opening`, `record_session_opening`) knows what
    happened.
20. "Let's end the session here": Claude calls `begin_session_wrap_up` and
    `record_session_wrap_up`; `get_play_status` shows no open session.

Data, restart and uninstall:

21. `~/Library/Application Support/Storywarden/` holds `storywarden.sqlite` and
    `campaigns/<campaign id>/policy/`, with `policy.v1.yaml` and one more
    version for each settings change of steps 17 and 18. The extension's
    folder lists the same files as in step 7.
22. Quit Claude Desktop (Cmd+Q). Note whether `storywarden.sqlite-wal` and
    `storywarden.sqlite-shm` are gone. Copy the `Storywarden` folder to
    `~/Desktop/Storywarden-backup`, as the player guide says.
23. Open Claude Desktop again: `mcp.log` shows a new start. In a new chat,
    "Continue Briarwood" opens "Session 2" and the story carries on.
24. Optional, if this user has a Node.js older than 24.15 installed (for
    example Node 22, which Desktop finds on its own): turn "Use built-in
    Node.js for MCP" off and restart Claude Desktop. `mcp.log` names the
    system Node it chose, and the server's log holds the message that names
    that Node's version and the setting; Claude sees no Storywarden tools.
    Turn the setting back on and restart.
25. Uninstall Storywarden in Settings > Extensions. Its folder under
    `Claude Extensions` is gone; `~/Library/Application Support/Storywarden/`
    stays.
26. Report each step as passed or failed, with Claude Desktop's version, the
    built-in Node version, the warning from step 4, the permission behaviour
    of steps 8 and 17, the screenshot from step 14, what step 15 showed, the
    refusal from step 18, and step 24 if you ran it. If the server did not
    start, attach the Storywarden lines of `mcp.log` and the server's log.

## Immediate Next Steps

The next work should be validation and live-play proof for the focused
`srd5e-basic` slice, not another generic platform foundation epic.

Recommended order:

1. run final module validation for `srd5e-basic@1.0.0`
2. run manual live-play proof scenarios through the GM runtime
3. record any gaps as focused follow-up issues rather than expanding the slice
   into a broad 5e implementation
4. keep the proof boundary clear:
   - `npm run module:check -- srd5e-basic@1.0.0`
   - authoring-only `examples/`
   - manual GM runtime play proof

## After The Slice Is Play-Validated

Once live play has proven the `srd5e-basic` slice, the next likely work is:

1. starter play validation with sample characters, encounters, rests, and spells
2. content expansion for more monsters, spells, items, and edge cases
3. broader 5e semantics such as spellbooks, known-spell classes, attunement,
   charges, and containers
4. UX polish for commands, audit readability, and authoring ergonomics
5. docs refresh to reflect the real 5e module scope and limits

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
