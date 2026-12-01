# Storywarden

Instructions for coding agents working in this repo. `AGENTS.md` is a symlink to this file, so
Claude Code and Codex read the same text.

## Project

Storywarden is a local, terminal-first AI game master platform: one strong GM voice on top of
deterministic mechanics, persistent state and auditable tool use. It is written in TypeScript on
NestJS and Nx, stores its state in SQLite through Drizzle, and runs the GM on the OpenAI or Claude
API with the player's own key, with the GM's deterministic tools in the same process. A local MCP
server serves the same tools over stdio.

The per-user data directory is named `Storywarden` (`~/Library/Application Support/Storywarden`
on macOS, `$XDG_DATA_HOME/Storywarden` on Linux, `%APPDATA%\Storywarden` on Windows); development
sets `STORYWARDEN_DATA_DIR=.storywarden-data` in `.env`.

## Current Status

Done:

- the deterministic tools, which the GM runs in process and the MCP server serves over stdio
- the OpenAI API runtime (`STORYWARDEN_PROVIDER=openai_api`): the GM and the campaign studio on the
  Responses API, with the tools in process and the session history kept client-side
- the Claude API runtime (`STORYWARDEN_PROVIDER=anthropic_api`): the GM and the campaign studio on
  an Anthropic API key, tools in process, one append-only history per session, server-side
  compaction
- no Codex: the Codex runtime and its turn context file are gone, and `STORYWARDEN_PROVIDER` has no
  default, so the TUI stops at startup without it, naming its values and the key each needs
- SQLite persistence with versioned migrations, on Node's built-in `node:sqlite`, so no app
  carries a native module; the apps run on Node 24.15 or newer (`engines`), development and CI on
  Node 26 (`.nvmrc`), and CI runs the end-to-end specs on Node 24.15.0 too
- versioned system modules in `systems/<system-id>/<version>/`, with starter character templates
- campaign pinning to one exact system module version
- file-backed campaign policy and prompt override loading
- the owner audit and `/audit`, turn explanations and `/explain-turn`
- prompt-assisted character creation, and YAML export and reload
- structured resolution for checks, saves, attacks and contests, with passive, auto and hidden
  rolls, through the module's resolution profiles, whose parameters (an ability, a skill, a
  weapon) the resolve tools take as `profileArguments`; the engine draws every roll's seed, and
  every roll is logged and listed in `/audit` and `/explain-turn`
- resources, effects, recovery, combat, initiative, time, travel and rest, for characters and
  encounter entities alike: the runtime-state, effect and recovery tools take a `subject`,
  instantiating a creature starts its resources from the module's definitions, and its effects
  count down with rounds and time
- narrative refs, relationships, consequences, threads and narrative influence audit
- module validation for authors (`npm run module:check`) and the module example harness
- the MCP server's host mode: started with no required argument, it gives an MCP client's model
  play's host tools (list systems and campaigns, create or choose a campaign, its characters and
  templates, a character draft, open the campaign's session, the connection's status, and the
  owner's audit, turn explanations, policy and character YAML) and runs the session tools on the
  session it opened as an external GM's calls, in implicit turns (`libs/play/src/presenters/mcp/`,
  design doc 6.5)
- a whole session from an MCP client: `open_session` returns the GM protocol, the standing GM
  instructions and the story so far, in the tool result, and the turn tools' descriptions tell
  the model to call it in every chat; host tools narrate the opening, begin and complete each turn
  and wrap the session up, and draft a campaign; a new chat picks the session up from its stored
  turns; hidden results are hidden by convention: the server marks a hidden result's text copy for
  the model only, but its structured copy goes out unmarked (design doc 6.5)
- one user-level data directory that the TUI and the MCP server share, so a campaign can move
  between them, and the system modules found from each app's bundle in the install's `systems/`
  (`resolveDataDir` and `bundledSystemsRoot` in core's `/config`)
- the Claude Desktop extension: `npx nx run @storywarden/mcp-server:pack-extension` packs the
  MCP server, its migrations, the system modules and the license notices of the third-party
  packages in the server's bundle into one `.mcpb` with a manifest that needs no setting, which
  the e2e specs unpack and start as Claude Desktop does (on Node 24.15.0 in CI too) and CI keeps
  as an artifact; the player guide is `docs/playing-in-claude-desktop.md`
- the license: the code is source-available under the PolyForm Shield License 1.0.0 (`LICENSE`,
  with its Required Notice), which every `package.json` names as `SEE LICENSE IN LICENSE` and the
  `.mcpb` carries; the 5e module's SRD 5.2.1 material stays under CC-BY-4.0, with its own
  `LICENSE` and the SRD's attribution statement at the top of its `README.md`
- three bundled modules: `reference-adventure`, `example-fantasy`, and `srd5e-basic`, a focused,
  SRD-backed 5e slice (Fighter and Cleric at levels 1-3, a bounded set of species and
  backgrounds, starter equipment, selected spells and starter monsters); its `srd5e_v1` provider
  computes a character's numbers from the module's compendium (Armor Class, hit points, the
  attack bonus of each weapon, saves and skills with proficiency, spell slots), gives an
  encounter entity of a creature its record's Armor Class, hit points, checks, saves, skills and
  the attack bonus of each attack action, and enforces the slice's rules for equipped armor and
  shields and the Cleric's prepared spells
- ending a campaign's open session without its wrap-up, when its opening keeps failing: from the
  TUI (`/campaign end-session <campaign-id>` when no session is live) and from an MCP client
  (`end_session_without_wrap_up`)

Not done:

- 5e content beyond that slice: more classes, species, spells, monsters, items and progression
- a manual live-play proof of the `srd5e-basic` slice through the GM runtime
- telling the GM to track a creature's state with those tools: neither the GM protocol, the
  GM contract nor the modules' prompts say so, and the GM's brief shows no creature state
  (SW-183)
- initiative scores and damage amounts rolled by the engine: the GM still passes them as numbers
  (SW-159)
- a live API call through the OpenAI or Claude API runtime; their specs run on fake clients, and
  they are the TUI's only runtimes
- a live session played from Claude Desktop, through the extension: the owner's checklist in
  `docs/current-state.md` ("Manual Proof In Claude Desktop") has not been run, and what Desktop
  shows of a hidden result's two copies, the marked text and the unmarked structured content, is
  unknown (SW-135); the `.mcpb` is unsigned and has no GitHub release yet
- vector retrieval
- loading code that a system module ships at run time. `libs/plugins/` holds only built-in
  provider code that is compiled into the apps
- everything under Direction below

Do not describe the repo as having a finished 5e game. It has a finished platform and a first,
narrow 5e slice. `docs/current-state.md` has the details.

## Direction

This is where the project is heading. The API-key runtimes, the MCP server's host mode and a
whole session from an MCP client are built so far. New work should move towards it:

- **Two ways to play on one engine.**
  - The MCP server becomes a complete way to play on its own. A player installs it in an MCP
    client (Claude Desktop first, others later) and plays from the chat, with the client's model
    as the GM: campaigns and characters, sessions, turns, the opening and the wrap-up, checkpoints,
    rules, audit and policy.
  - The TUI stays the richer client. Storywarden runs the GM itself, with guided campaign and
    character creation, opening and wrap-up narration, and hidden rolls that stay hidden.
  - A web client with its own local server may follow. It would run the GM the way the TUI does.
- **One set of use cases.** The TUI, the MCP server and a later web client expose the same
  commands and queries. Write a capability once in the libraries and expose it through each
  client; never duplicate logic in a client. Flows that call our own GM in the middle (the GM
  turn, the session opening and wrap-up, campaign drafts) are being split into operations that an
  external GM can drive: a brief, then a command that records the result.
- **API-key runtimes (done).** The Codex subprocess is gone. The TUI's GM runs on an OpenAI or
  Anthropic API key, chosen by the player with `STORYWARDEN_PROVIDER` (no default), with its tools
  in process. Each runtime keeps its session's conversation history itself
  (`libs/core/src/ai-providers/adapters/openai/` and `adapters/claude/`). Only the TUI's
  bundle carries the provider SDKs; the MCP server runs no GM and binds none.
- **Simple install.** Non-technical players should install the MCP server in Claude Desktop with
  one click. The `.mcpb` extension that does it is built (`apps/mcp-server/extension/`); its proof
  in Claude Desktop is still open.
- **MCP mode is tools only.** It does not rely on MCP prompts, resources or client-specific
  features, so other clients stay possible. The client keeps the chat history and can show tool
  results, so hidden rolls are hidden there only by convention; the TUI keeps them secret.

## Architecture

- An Nx monorepo: apps in `apps/`, one library per bounded context in `libs/`, each an Nx
  project named `@storywarden/<name>`. The contexts form one acyclic chain:
  `audit ← rules ← characters ← {combat, checks, campaigns} ← narrative ← game-systems ← play`.
  `core` and `shared` sit under all of them.
- Each library is one NestJS module. Each process (the TUI, the MCP server, module-check) creates
  one standalone application context from its app's root module. Every provider is a singleton;
  the campaign or session of a call travels as a value (`CampaignContext`, `SessionContext`).
- Inside a library: `domain/` (aggregates, entities, value objects, domain events, read models,
  pure rules), `application/` (commands, queries and their handlers, ports, the services that
  remain), `infrastructure/` (Drizzle repositories, file loaders, adapters), `presenters/mcp/`
  (the GM's tools), `testing/`, the Nest module at the root, and `index.ts`.
- CQRS in every context: every write a command, every read a query, one handler each. A tool
  maps its input to a command or query; the handler loads, applies the domain rule and writes in
  one synchronous transaction with its audit entry, then publishes its events. Combat is
  event-sourced; the other aggregates are stored as state.
- Persistence is Drizzle on one `node:sqlite` connection per application context; the schema of
  every table lives in core, migrations are drizzle-kit's.
- `docs/architecture/design.md` is the full design and wins where anything else disagrees.
  `docs/architecture/overview.md` describes the runtime flow.

## Skills

Skills live in `.claude/skills/<name>/`, each a lean `SKILL.md` with its depth in `references/`.
Load the matching skill before you write code or configuration:

- `storywarden-architecture`: this repo's conventions. The context map and what each library
  owns, the layers and file names, modules, ports and context values, CQRS and aggregates,
  Drizzle repositories and migrations, MCP tools, test helpers, adding a library, and which specs
  guard each kind of change.
- `nestjs`: NestJS 12 and `@nestjs/cqrs` facts: modules and dependency injection, abstract-class
  ports, application contexts, lifecycle, CQRS and event-sourced aggregates, testing with
  `Test.createTestingModule`, MCP servers.
- `nx`: Nx 24 facts: projects, inferred tasks, tags and `@nx/enforce-module-boundaries`,
  `@nx/vitest`, TypeScript project references, caching, `nx affected` and CI.

Keep a skill's `SKILL.md` short and its detail in `references/`.

## Core Invariants

- One campaign pins exactly one `systemModuleId` and one exact `systemModuleVersion`.
- Prompts live outside code and resolve in this order: campaign override, system locale, system
  default locale. Only the engine's GM contract (`buildGmContract`), which opens every GM's
  instructions and which no override replaces, is in code; it says the play mode and the policy
  summary outrank free text replayed from the session.
- Campaign policy is file-backed and versioned.
- Durable mechanics and state changes go through deterministic tools.
- The engine draws every roll's seed (checks' `DiceSeeds`); no tool input takes one, and every
  roll, `roll_dice` included, is logged with its seed, its result and its turn, and listed in
  `/audit` and `/explain-turn` whatever its visibility.
- Rules lookups stay scoped to the active module pack.
- Every id a tool takes stays in the active campaign, and in the active session where the object
  belongs to one (design doc section 5.8).
- Missing pinned policy files for existing campaigns are an error.
- Filesystem-derived ids and locale segments are validated before path use.
- Hidden mechanics are persisted with visibility metadata and their turn, and remain available to
  `/audit` and to `/explain-turn` for that turn; a GM's mechanics outside a begun turn, an external
  GM's over MCP or the internal GM's in the opening and wrap-up, run in an implicit turn, which the
  explanation covers too.
- `scene.openThreads` stay ephemeral scene framing; durable narrative state lives in the
  narrative tables.
- Narrative state uses typed refs and semantic mutations, not arbitrary graph patches.
- Module `examples/` are authoring-only and never affect runtime boot: example loading lives in
  `libs/game-systems/src/application/authoring/`, the example harness in
  `libs/play/src/application/module-examples/`, which only specs import, and the module loader
  has no examples section or flag.

`docs/architecture/invariants.md` explains each one and the code that holds it.

## Key Paths

The `storywarden-architecture` skill's `references/context-map.md` has each project's module,
ports, commands and queries.

- `apps/tui/` (`scope:tui`): the ink terminal app, a thin client of play (`npm run dev`)
- `apps/mcp-server/` (`scope:mcp-server`): the stdio MCP server an MCP client starts with no
  required argument (`--data-file` and `--systems-root` are optional); it parses its own
  arguments, holds its client's connection and serves play's host tools and the session tools;
  `extension/` holds the Claude Desktop extension's assembly script (`assemble-extension.ts`, run
  by the `pack-extension` target) and icon, and its git-ignored `extension/dist/` the packed
  `storywarden.mcpb`
- `apps/module-check/` (`scope:module-check`): validates the system modules
  (`npm run module:check`)
- `apps/mcp-server-e2e/` (`type:e2e`): specs that drive the built MCP server and the packed
  extension, with the `tools/list` snapshot and the golden session
- `libs/play/` (`scope:play`): the use cases and the facade (`StorywardenService`), the live
  session, the GM turn, opening and wrap-up as operations any GM drives (`BeginGmTurnCommand`,
  `CompleteGmTurnCommand`, implicit turns; design doc 7.6) with the internal GM's compositions
  (`PlayTurnHandler`), the GM agent and its brief, the campaign studio (the draft's brief, its
  submission and the draft agent), the tool order (`TOOL_PROVIDERS`), the MCP host tools and
  their registries (`presenters/mcp/`: `HOST_TOOL_PROVIDERS`, `HostConnection`,
  `HostToolRegistries`, and `GM_PROTOCOL`, how a client's model drives a session),
  `PlayModule` (the runtime's root module) and `ContextPortsModule`
- `libs/campaigns/` (`scope:campaigns`): campaigns and their pin, canon, policy versions,
  sessions, scene and recap, checkpoints, campaign drafts; the scene tools
- `libs/characters/` (`scope:characters`): characters, creation, sheets, resources, effects,
  recovery, advancement, owned items and powers, encounter entities; their tools
- `libs/combat/` (`scope:combat`): combat, initiative, time, travel and rest, event-sourced; the
  combat tools
- `libs/checks/` (`scope:checks`): checks, saves, attacks, contests and dice; their tools
- `libs/narrative/` (`scope:narrative`): narrative refs, relationships, consequences, threads,
  influences and the GM's narrative packet; the narrative tools
- `libs/rules/` (`scope:rules`): rules packs, the compendium and rules search; the rules tools
- `libs/audit/` (`scope:audit`): the event log, turns, turn explanations and the owner audit
- `libs/game-systems/` (`scope:game-systems`): system module discovery, loading, validation and
  authoring checks, `GameSystemRegistry`, and the adapters that serve every context's system
  port
- `libs/core/` (`scope:core`): entry points `/database` (connection, Drizzle schema, migrations,
  transactions), `/config`, `/ai` (the `AgentRuntime` port, `AgentRuntimeModule`,
  `UnconfiguredAgentRuntime`; no provider SDK), `/ai-providers` (the OpenAI and Claude adapters
  and `AiModule`, which provides the configured one; only the TUI imports it, through play's
  `/ai-providers`), `/mcp` (the `@Tool` decorator and the tool registry), `/filesystem` and
  `/testing`
- `libs/shared/` (`scope:shared`): `/domain` (the shared kernel and the domain base classes),
  `/process` (`runsAsProgram`, which every app's entry calls), `/util` and `/testing`
- `libs/plugins/srd5e-v1/` (`scope:plugins`): the 5e SRD advancement provider; only
  game-systems imports it
- `tools/architecture/` (`scope:tooling`): specs that pin the tags, the dependency constraints
  and the layer rule, and the guard that keeps forbidden terms out of the tree
- `tools/build/`: the rolldown config of every app, the plugin that writes the third-party
  notices of a bundle (`third-party-notices.ts`, with the standard license texts in `licenses/`),
  and the Vitest config of every project; the root project's `test` target runs its specs
- `eslint.config.mjs`, `eslint/`: the flat config with the dependency constraints, the layer
  rule generator (`layers.mjs`) and the local rule `no-type-import-injection.mjs`
- `nx.json`, `tsconfig.base.json`: the Nx plugins and the compiler options (legacy decorators
  with metadata); the root `package.json` is the Nx project `storywarden` (`scope:tooling`)
- `systems/`: the versioned system modules

## Layout and Import Rules

- An import from another project names one of its entry points (`@storywarden/<lib>`,
  `@storywarden/<lib>/testing`, `@storywarden/core/database`, …), never a path into its `src/`
  and never an app. Each `package.json` maps its entry points in `exports`; lint rejects any
  other path.
- Imports inside a project are relative, without a `.js` suffix. Code inside a library never
  imports its own entry point. An `index.ts` only re-exports.
- Only specs and `testing/` folders import a `testing/` folder or a `/testing` entry point. An
  app's test helpers sit in `apps/<app>/src/testing/`.
- Each project has one `scope:` and one `type:` tag. `@nx/enforce-module-boundaries` in
  `eslint.config.mjs` holds which tags may depend on which and reports cycles; specs count. A
  new edge is one tag in one constraint and must keep the chain acyclic. Only game-systems
  imports a plugin; the TUI imports only play and shared.
- The layer rule (`eslint/layers.mjs`): `domain/` imports only `domain/`, values only from
  `@storywarden/shared/domain` and `/util`, other projects only with `import type`, and no
  package but `zod` and `@nestjs/cqrs`; `application/` adds `domain/`; `infrastructure/` and
  `presenters/` add `application/`; only module files and `index.ts` import `presenters/`.
- A port is an abstract class with abstract members only, the injection token; its adapter
  `extends` exactly one port. Import an injected class as a value, never with `import type`, or
  Nest sees `Object` and fails at bootstrap.
- No provider holds a campaign or session: a method takes the `CampaignContext` or
  `SessionContext` of its call. A port that a later library implements is bound in play's
  `ContextPortsModule`.
- Tool classes in `presenters/mcp/` dispatch commands and queries; the handlers do the work. A
  rule that spans two libraries is a named class owned by the library whose state it changes.
- Specs sit next to their subject as `<subject>.spec.ts` (`<subject>.<aspect>.spec.ts`,
  `.spec.tsx` for ink components), never read `process.env` and never build paths from
  `process.cwd()`: they take the systems root from `@storywarden/game-systems/testing` and other
  files relative to `import.meta.url`.

## How To Work Safely

- Never push to `main`. Work on a branch and open a pull request; the repo allows squash merges
  only, and the pull request title becomes the commit subject on `main`. A GitHub ruleset on
  `main` rejects direct pushes, force pushes and deletion, and merges a pull request only when
  both CI jobs pass. `.githooks/pre-push` refuses a push to `main` locally too, once
  `git config core.hooksPath .githooks` is set; it only fails earlier.
- The repo is public and the issue tracker (Linear) is private. Pull request titles and bodies,
  commit messages and review comments name an issue by its id (`SW-123`), never with a
  `linear.app` link. The forbidden-terms spec keeps such links out of the tree, not out of GitHub.
- Preserve the separation between storytelling and mechanics.
- Keep system-specific behaviour in system modules, not in core runtime code. Code a module
  cannot express as data lives in `libs/plugins/` and is registered in
  `libs/game-systems/src/infrastructure/built-in-advancement-providers.ts`.
- The code is source-available, never "open source": the PolyForm Shield License 1.0.0 forbids
  competing products. The 5e module is under CC-BY-4.0 (`systems/README.md`, "Licenses"): keep its
  `LICENSE` and the SRD 5.2.1 attribution statement at the top of its `README.md`, add no other
  attribution for the SRD anywhere, and describe compatibility only as "compatible with fifth
  edition" or "5E compatible".
- Some old words are stored data or contracts and stay: `cadence` and `resolution` in event
  kinds, columns, module format keys, MCP tool names and JSON properties, and `CharacterScope`
  (design doc section 3.2). Do not rename them.
- Before you finish, look up your change in the `storywarden-architecture` skill's
  `references/change-impact.md` and run the specs it lists. The guards that catch the most:
  - `libs/play/src/application/tool-server/tool-providers.spec.ts`: the order of all 57 tools,
    and the 56 without a turn context
  - `libs/play/src/presenters/mcp/host-tool-registries.spec.ts`: the order of play's 31 host
    tools, which the MCP server lists before the 57, and how session tools bind to a connection
  - `libs/play/src/application/tool-server/tool-providers.turn-events.spec.ts`: every tool called
    in one GM turn, and every event it appends carrying that turn
  - `apps/mcp-server-e2e/src/mcp-stdio.spec.ts`: the `tools/list` snapshot, every tool's schema
    (update with `npx nx e2e @storywarden/mcp-server-e2e -- src/mcp-stdio.spec.ts -u` and review
    the diff)
  - `apps/mcp-server-e2e/src/golden-session.spec.ts`: a whole session from MCP clients through
    the built server, with a TUI turn between two chats; every event of a tool that writes carries
    its turn
  - `apps/mcp-server-e2e/src/claude-desktop-extension.spec.ts`: the packed `.mcpb`, its manifest
    and contents, and its server started as Claude Desktop starts it
  - each library's `<library>.module.spec.ts` and `libs/play/src/play.module.spec.ts`: the
    wiring resolves
  - `tools/architecture/src/*.spec.ts`: the tags, constraints and layer rule
  - `tools/architecture/src/forbidden-terms.spec.ts`: no file outside `docs/history/` that git
    tracks or would track names the project's earlier working name, the trademark the 5e module
    avoids or a link into the issue tracker, in its text or its path, and every match is listed as
    `path:line: text`. The spec holds the terms and the excluded folder, each with its reason
- When your change makes `CLAUDE.md`, a skill, `README.md` or a doc wrong, fix it in the same
  change.

## Commands

The npm scripts run Nx targets, which Nx caches; add `--skip-nx-cache` to a target to run it
again.

- `npm run dev`: builds the TUI bundle, then runs the TUI with `node` as npm's direct child, so
  ink owns the terminal. It needs `STORYWARDEN_PROVIDER` and its API key, in the environment or in
  `.env`. `nx run @storywarden/tui:serve --tui=false` does the same through Nx; without
  `--tui=false`, Nx's terminal UI takes the keystrokes
- `npm test`: `nx run-many -t test e2e`, every project's specs and the end-to-end specs. The
  `e2e` target builds the MCP server bundle and packs the extension first, and the TUI's and
  module-check's `test` targets build their own bundles. One project:
  `npx nx test @storywarden/combat`.
  Everything after `--` goes to Vitest, with paths relative to the project:
  `npx nx test @storywarden/core -- src/mcp -t 'binds each tool'`
- `npm run check`: `nx run-many -t typecheck`, `tsc --build` per project on the declarations of
  the projects it imports. After adding or removing a dependency between projects, run
  `npx nx sync`; CI runs `nx sync:check`
- `npm run lint`: ESLint for every project
- `npx nx run @storywarden/mcp-server:pack-extension`: builds the MCP server and packs the Claude
  Desktop extension into `apps/mcp-server/extension/dist/storywarden.mcpb`, validating its
  manifest; the `e2e` target runs it first
- `npm run module:check`: builds the checker and runs it over `systems/`;
  `npm run module:check -- reference-adventure@0.1.0` checks one module
- `npm run format` and `npm run format:check`: Prettier over every file
- `npx drizzle-kit generate --name <change>`: writes the next migration from a Drizzle schema
  change into `libs/core/src/database/migrations/`; review it
- `npm run test:watch`: builds the TUI, module-check and MCP server bundles and packs the extension
  once, then runs Vitest in watch mode over every project; pack again
  (`npx nx run @storywarden/mcp-server:pack-extension`) after changing code the server runs

When an agent runs Nx, Nx prints only a summary and the path of each failed task's log; add
`--output-style=stream` to see the output inline.

Nx loads the root `.env` into every task it runs. Code reads its configuration from the env
object it is given, and only the TUI's entry passes `process.env`, so no spec may read
`process.env`.

## Verification

Run these before claiming completion. CI runs Prettier, `nx sync:check` and the same Nx targets
(`lint`, `typecheck`, `test`, `e2e`, `build`, `check-modules`): on a pull request the tasks its
change affects, on `main` all of them. It keeps the `.mcpb` that the `e2e` target packs as the
run's artifact, for a week.

- `npm run format:check`
- `npm run lint`
- `npm run check`
- `npm test`
- `npm run module:check`

`npm test` includes the forbidden-terms guard, `tools/architecture/src/forbidden-terms.spec.ts`.
Every file git does not ignore is an input of that project's `test` target, so a change to any
file, a doc included, runs it again, locally and in CI.

ESLint uses typescript-eslint `strictTypeChecked`. Do not disable rules with comments or
per-file config; fix the type or the code instead. Never use `any`; use a real type, a generic or
`unknown`.

ESLint caps production code in `apps/*/src/` and `libs/**/src/` at 150 lines per function and
400 lines per file, not counting blank lines and comments; specs, `testing/` folders and e2e
projects are exempt. Split code that outgrows it by responsibility, keep the file's path and
exports stable, and move the internals into a folder named after the file, as
`libs/rules/src/infrastructure/persistence/drizzle-rules.repository.ts` does with
`drizzle-rules-repository/`.

## Docs

- `README.md`: for outside readers: what Storywarden is, its features, how it works, getting
  started in the terminal and in Claude Desktop, status and direction, and the license
- `SECURITY.md`: how to report a vulnerability privately, and which versions get fixes
- `CONTRIBUTING.md`: the contribution terms (Apache-2.0 by opening a pull request), setup, the
  scripts, the verification set, the `pre-push` hook and the squash-merge rule;
  `.github/pull_request_template.md` carries the terms' checkbox
- `docs/playing-in-the-terminal.md`: the TUI's player guide: a first campaign, every slash command
  (which `apps/tui/src/commands/catalog.spec.ts` checks against the TUI's catalog), the keys and
  the mouse
- `docs/configuration.md`: the environment variables, the provider and the default models and
  why, what a session costs, the data directory, and the MCP server's arguments
- `docs/current-state.md`: what works and what does not, in detail
- `docs/architecture/design.md`: the code's design (layout, contexts, names, modules, run-time
  context, tools, CQRS, persistence, tests, toolchain)
- `docs/architecture/overview.md`, `invariants.md`, `ai-adapters.md`: the runtime flow, the
  invariants, adding an AI provider
- `docs/testing.md`, `docs/billing-and-auth.md`, `docs/distribution-notes.md`
- `docs/claude-desktop-extension.md`: the Claude Desktop extension: the spike (SW-122) on the
  `.mcpb` format, the Node that Claude Desktop runs a server on and the SQLite driver choice, and
  the extension `pack-extension` packs (SW-127)
- `docs/playing-in-claude-desktop.md`: the player guide for the Claude Desktop extension
- `docs/roadmap.md`, `docs/reference/dm-toolkit-reference.md`,
  and the 5e planning in `docs/srd-and-campaign-strategy.md` and
  `docs/srd-and-campaign-phases-and-epics.md`
- `systems/README.md`: the system module format and the modules' licenses
- `docs/how-it-was-built.md`: how the project was built, for outside readers, with its numbers
- `docs/history/`: the historical records, below

Historical records, with the paths and names of their time, are in `docs/history/` (its
`README.md` describes them): `specs/` and `plans/` (the original design specs and implementation
plans), `architecture/` (how the code moved to Nx, NestJS, Drizzle and CQRS, the toolchain spike,
and the notes on the removed Codex runtime) and `platform-readiness-epics.md` (the platform epics
done before the first 5e module). They are not kept up to date; never edit them to match the code.
