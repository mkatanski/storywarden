# Storywarden

Storywarden is a local, terminal-first AI game master. One GM voice, run on the Claude or OpenAI API with your own key, narrates and paces the game, while deterministic local tools own the mechanics: dice, checks, resources, combat, time and narrative state. Every durable change goes through a tool, persists in SQLite and stays auditable, including the rolls the players do not see.

The npm package and the MCP server name (`codex-dm`) still carry the project's earlier name, `codex-dm`, as do the environment variables (`CODEX_DM_*`) and the database file (`codex-dm.sqlite`). The per-user data folder is already called `Storywarden`.

## Status

The platform is finished: the live GM runtime, the deterministic MCP tools, SQLite persistence, versioned system modules, file-backed campaign policy and prompts, character creation and YAML export, structured checks, resources, effects, recovery, combat and time, narrative state, owner audit, and module authoring support with `module:check`.

The first D&D content is a narrow slice, not a finished D&D game. `dnd5e-basic@1.0.0` is SRD-backed and covers Fighter and Cleric at levels 1-3, a bounded set of species and backgrounds, starter equipment, selected spells and starter monsters. It still needs manual live-play proof through the GM runtime. `docs/current-state.md` has the details and the limits.

The repo ships three system modules in `systems/<system-id>/<version>/`:

- `example-fantasy@0.2.0`: a minimal smoke pack
- `reference-adventure@0.1.0`: a reference pack that shows practical authoring patterns, with authoring-only `examples/`
- `dnd5e-basic@1.0.0`: the focused SRD-backed D&D slice (`systems/dnd5e-basic/1.0.0/README.md`)

## Direction

Storywarden is moving towards two ways to play on one engine. The API-key runtimes are built, and so is a whole session from an MCP client; today the app runs as described in the rest of this README.

- **Play from an MCP client.** The MCP server is becoming a complete way to play on its own. You install it in an MCP client, Claude Desktop first, and play from the chat: create a campaign and characters, open and resume sessions, play turns and end sessions, with the client's model as the GM, and the owner's audit and policy tools. All of that works today (see "The MCP server"). It installs in Claude Desktop with one click, from one `.mcpb` file, so players who never open a terminal can use it: [`docs/playing-in-claude-desktop.md`](docs/playing-in-claude-desktop.md) is the player guide; its proof in Claude Desktop is still open.
- **Play in the terminal.** The TUI stays the richer client. Storywarden runs the GM itself, with guided campaign and character creation, opening and wrap-up narration, and hidden rolls that stay hidden from the player. In an MCP client the GM is only told not to reveal them, because the client can show tool results.
- **Your own API key.** Done: the GM runs on the Anthropic or OpenAI API with a key the player provides (`CODEX_DM_PROVIDER=anthropic_api` or `CODEX_DM_PROVIDER=openai_api`), with its tools in the app's own process.
- **One engine.** The TUI, the MCP server and a web client with its own local server, which may come later, all use the same use cases. Nothing is implemented twice.

`docs/roadmap.md` places this next to the work on the D&D slice.

## Requirements

- Node.js 24.15 or newer, which `package.json` declares in `engines`, and Node 26 for development: `.nvmrc` pins 26, the version development and CI use, so `nvm use` picks it up. The floor is 24.15 because Claude Desktop runs the MCP server on the Node 24 of its Electron, and the database runs on Node's built-in `node:sqlite`, a release candidate from Node 24.15 on; CI runs the end-to-end specs on Node 24.15.0 too. Nothing is compiled on install: the apps carry no native module.
- Your own API key: an Anthropic API key (`anthropic_api`), which runs the GM on the Claude API, or an OpenAI API key (`openai_api`), which runs it on the OpenAI API. `CODEX_DM_PROVIDER` chooses one and has no default (see Environment). The app never shares or proxies anyone else's access; see `docs/billing-and-auth.md` and `docs/distribution-notes.md`.
- A real terminal: the TUI needs a TTY.

## Getting Started

```sh
nvm use
npm ci
cp .env.example .env   # then set CODEX_DM_PROVIDER and the API key it needs
npm run dev
```

`npm run dev` builds the TUI bundle, then starts the TUI. Create a campaign with `/campaign create`, then play by typing free text; slash commands control everything else.

`main` only changes through squash-merged pull requests. After cloning, run `git config core.hooksPath .githooks` once to enable the `pre-push` hook that blocks pushes to `main`.

## Scripts

- `npm run dev`: build and start the TUI
- `npm test`: every project's specs and the end-to-end specs
- `npm run check`: type checking
- `npm run lint`: ESLint
- `npm run format` (or `npm run format:check`): Prettier
- `npm run module:check`: validate every module in `systems/`; `npm run module:check -- reference-adventure@0.1.0` checks one
- `npm run test:watch`: Vitest in watch mode over every project

Before a change is done, run the full set: `npm run format:check`, `npm run lint`, `npm run check`, `npm test` and `npm run module:check`. CI runs Prettier and the same checks on pull requests to `main` (the tasks a change affects) and on pushes to `main` (all of them). `docs/testing.md` explains the test layout and the targeted runs.

## Playing

In the live REPL:

- `/systems` lists installed system modules
- `/campaign` shows campaign subcommands
- `/campaign list` shows saved campaigns
- `/campaign create` starts guided campaign onboarding and requires at least one playable character
- `/campaign resume <campaign-id>` reconnects to the latest open session or opens a new one
- `/campaign status` shows the active campaign and session
- `/campaign end-session` runs GM-guided wrap-up and closes the active session
- `/campaign draft <theme>` drafts a local campaign seed during a session and promotes it to canon
- `/character list` shows campaign character summaries
- `/character import <template-id>` copies a bundled system template or user library template into the campaign
- `/character create <prompt>` starts a prompt-assisted character draft
- `/character choose <option-id>` applies the next draft choice
- `/character export` writes the first campaign character to YAML
- `/character reload` reloads the exported YAML back into runtime state
- `/rules <query>` searches the local rules pack
- `/checkpoint <label>` saves a checkpoint snapshot to the local SQLite store
- `/policy show` displays the active campaign policy
- `/policy diff <from> <to>` shows field-level differences between policy versions
- `/policy set <path> <value>` writes the next draft policy version
- `/policy activate <version>` activates a policy version for the next turn
- `/audit` shows the hidden mechanics of the current session: the structured explanations, and the hidden events no explanation covers, each with the id of its turn, which `/explain-turn` takes
- `/explain-turn <turn-id|latest>` explains one recorded turn with its captured policy version and its hidden mechanics
- `/quit` exits the session

The TUI takes over the terminal with an alternate screen buffer and handles the mouse itself: the wheel scrolls the chat, click-drag highlights text across messages, and on release the selection is copied to your clipboard via OSC 52. While the TUI is running your terminal's native click-drag selection and `Cmd+f` search are suspended — `Ctrl+End` jumps to the latest message, `Ctrl+Home` scrolls to the oldest, `PgUp`/`PgDn` move by half a screen. Inside tmux set `set -g mouse on` for wheel events to reach the TUI. Input submits on Enter, Shift/Alt+Enter inserts a newline, `Ctrl+C` exits. While the GM is thinking, the first `Ctrl+C` only shows a hint, because the running GM turn cannot be cancelled; a second `Ctrl+C` before the GM answers force-exits without waiting for it.

### The MCP server

The MCP server serves the same engine to an MCP client, whose model is the GM. Players install it in Claude Desktop as an extension, with a double-click and no terminal: [`docs/playing-in-claude-desktop.md`](docs/playing-in-claude-desktop.md) is their guide. `npx nx run @storywarden/mcp-server:pack-extension` packs that extension into `apps/mcp-server/extension/dist/storywarden.mcpb`, and CI keeps the file as an artifact for a week; `docs/claude-desktop-extension.md` describes it.

To run the server from a checkout instead, build it and point your client at the bundle; it needs no argument:

```sh
npx nx run @storywarden/mcp-server:build
node apps/mcp-server/dist/main.js        # what the client runs, on stdio
```

In Claude Desktop's `claude_desktop_config.json`, for example:

```json
{
  "mcpServers": {
    "storywarden": { "command": "node", "args": ["/path/to/ttrpg/apps/mcp-server/dist/main.js"] }
  }
}
```

It opens the per-user database (see Local database), so the TUI's campaigns are there too. `--data-file <file>` and `--systems-root <folder>` override the database and the system modules.

Playing from the client's chat:

- Ask the model to start or continue a game. It lists systems and campaigns, creates or chooses a campaign, lists the character templates and imports one or steps through a character draft with you, and opens the campaign's session (`open_session`).
- `open_session` hands the model its GM instructions (the GM contract, the module's prompts and the campaign policy) and how to drive the session with the tools; the model needs nothing else from you. It calls it again at the start of every chat.
- The model narrates the session's opening, then answers each of your messages as a GM turn: it begins the turn, runs the mechanics (checks, combat, resources, rules lookups) with the tools, and records its narration before it shows it to you. Every change lands in the session's audit, as in the TUI; creating a campaign, and character work before its first session, log nothing.
- Say you want to stop, and the model wraps the session up, which ends it. The next `open_session` opens the campaign's next session.
- A new chat continues where the last one stopped: Storywarden keeps the story (the recap and the recent dialogue), not the chat. You can also continue the same campaign in the TUI.
- The model can draft a campaign seed for a theme you give it during a session, as `/campaign draft` does.
- The owner's tools give you the TUI's owner commands when you ask for them: the audit and a turn's explanation (`get_owner_audit`, `explain_turn`), the campaign policy (`get_campaign_policy`, `diff_campaign_policy`, `set_campaign_policy`, `activate_campaign_policy`) and the first character's YAML (`export_first_character`, `reload_first_character`). The policy tools can raise the campaign's kid safety level but never lower it: lower it with the TUI's `/policy set` and `/policy activate`, or in the policy file. They carry an explicit `destructiveHint`, so a client that acts on it asks you before it changes the policy.

**Hidden rolls are not secret in an MCP client.** The client can show you every tool call and its result, and a hidden roll's result is among them. The model is told never to reveal hidden results. The server marks the text of a hidden result for the model only, but it sends the same result as structured data too, which carries no such mark, so your client keeps a hidden roll from you only if it shows you neither. Only the TUI keeps hidden rolls secret. The owner's audit (`/audit` in the TUI, `get_owner_audit` and `explain_turn` over MCP) lists them for MCP sessions too.

Don't play the same campaign in the TUI and an MCP client at the same time: one session played from two processes at once is not supported, and Claude Desktop keeps the server running for as long as it runs. Close one before you resume the campaign in the other.

## Environment

- `CODEX_DM_PROVIDER` chooses the AI provider the GM runs on, and has no default: `anthropic_api` runs it on the Claude API (the Messages API) and bills your Anthropic API key; `openai_api` runs it on the OpenAI API (the Responses API) and bills your OpenAI API key. Either way the GM's tools run in the app's own process. Without it, the TUI stops at startup with a message that names the variable, its values and the key each needs
- `OPENAI_API_KEY` is only required, and only read, when `CODEX_DM_PROVIDER=openai_api`
- `OPENAI_MODEL` defaults to `gpt-6.2-sol`
- `OPENAI_REASONING_EFFORT` defaults to `medium`; it accepts the levels the OpenAI API knows (`none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`). Each model supports only some of them: `gpt-6.2-sol` rejects `none`
- `ANTHROPIC_API_KEY` is only required, and only read, when `CODEX_DM_PROVIDER=anthropic_api`
- `ANTHROPIC_MODEL` defaults to `claude-opus-5-5`
- `ANTHROPIC_EFFORT` defaults to `medium`; it accepts the levels `@anthropic-ai/sdk` knows (`low`, `medium`, `high`, `xhigh`, `max`), but each model supports only some of them
- `CODEX_DM_DATA_DIR` names the data directory; without it, the apps use the per-user one (see Local database)

The TUI reads them from its environment, and from a `.env` file in the folder it starts in when there is one; a variable set in the environment wins over the file. The file is optional, so an installed TUI starts in any folder with its settings in the shell, and a `.env` that exists but cannot be read stops it with an error that names the file. The MCP server reads no `.env` and needs no provider, because it runs no GM: its settings come from the environment and the arguments its client launches it with. `.env.example` lists the variables; copy it to `.env` to start from it. A value a variable does not take stops the app at startup with an error that names the variable and the values it accepts.

### Local database

The TUI and the MCP server keep their data in one data directory per user, so a campaign started in one can be played in the other:

- macOS: `~/Library/Application Support/Storywarden`
- Linux: `$XDG_DATA_HOME/Storywarden`, by default `~/.local/share/Storywarden`
- Windows: `%APPDATA%\Storywarden`

`CODEX_DM_DATA_DIR` names another folder instead, and a relative path is resolved against the folder the app starts in. `.env.example` sets it to `.codex-dm-data`, so a development checkout keeps its data in the repository. Without that variable, a `.codex-dm-data` folder in the working directory is not picked up: point `CODEX_DM_DATA_DIR` at it, or move its contents into the per-user folder. The MCP server finds the data directory the same way, and the system modules in the `systems/` folder of its install (three folders above its bundle, `apps/mcp-server/dist/main.js`); its `--data-file` and `--systems-root` arguments override them, so a package with another layout passes `--systems-root`.

Campaign state lives in `codex-dm.sqlite` inside the data directory. The TUI and the MCP server may have it open at the same time, so it uses SQLite's write-ahead log: while either runs, `codex-dm.sqlite-wal` and `codex-dm.sqlite-shm` sit next to it, and they go away when the last connection closes. Before the first public release the migration history was squashed into one baseline (`libs/core/src/database/migrations/20261128124509_baseline/migration.sql`), so a database created before that change cannot be upgraded. The app refuses to open it and names the file. Delete that file, or the whole data directory to also drop the campaign files that belonged to it, and start again.

The migrations are Drizzle's, in drizzle-kit's folder format, and each one applied is recorded in the database's `__drizzle_migrations` table. A database from before Drizzle took over, whose history is the baseline in `schema_migrations`, is adopted the first time a newer version opens it: the baseline is recorded as applied and no data changes. A version of the app from before that change can no longer open an adopted database; it fails with `table campaigns already exists` and changes no data. A database that a newer version migrated is refused with an error that names its unknown migrations.

### Default model

With `CODEX_DM_PROVIDER=openai_api` the default is `gpt-6.2-sol` with `medium` reasoning effort. Game mechanics run in deterministic tools, so a GM turn needs reliable tool use and good prose more than maximum reasoning. It was checked on 2026-11-29 against the OpenAI API's model list, which recommends `gpt-6.2-sol` for balanced everyday use: it serves the Responses API with function calling and structured outputs, a 1.05M-token context, and costs $2/$10 per million input/output tokens, against $8/$40 for `gpt-6.2-astra`. Above 272k input tokens a request costs more, so the adapter compacts long sessions before they get there.

For richer narrative judgment, set `OPENAI_MODEL=gpt-6.2-astra` (the most capable model, slower) or raise `OPENAI_REASONING_EFFORT`. Both cost more per turn.

With `CODEX_DM_PROVIDER=anthropic_api` the default is `claude-opus-5-5` at `medium` effort, for the same reason: the mechanics run in deterministic tools, and the player waits for every turn. `medium` is Anthropic's recommended starting level for that model; raise `ANTHROPIC_EFFORT` for deeper narrative reasoning at a higher cost per turn. The model always thinks, so effort is the only control over how much. Any model that takes adaptive thinking and an effort level works; `docs/architecture/ai-adapters.md` (section 9) describes how the adapter keeps a long session's history inside the context window.

See `docs/billing-and-auth.md` for the provider modes and what each one bills.
See `docs/distribution-notes.md` for repository-distribution guardrails and the user-owned-auth requirement.

## Features

- live GM runtime on the Claude or OpenAI API with your own API key, and the tools in process
- a whole session from an MCP client such as Claude Desktop, with the client's model as the GM: the opening, turns and wrap-up as tools, and the GM's instructions in the tool results
- deterministic local MCP tool bridge for rules, compendium, scene state, checkpoints, characters, mechanics, combat and time, and narrative state
- SQLite source of truth
- versioned system modules loaded from `systems/<system-id>/<version>/`
- per-campaign module pinning, locale, versioned policy files, and next-turn policy activation
- campaign prompt overrides with locale fallback to module prompt fragments
- prompt-assisted character creation plus campaign-bound YAML export/reload
- generic resolution primitives for checks, saves, attacks, and contests
- passive, hidden-roll, auto-resolution, and success-with-cost semantics
- persistent resources, effects, recoveries, and progression-aware expiry
- combat, initiative, time, travel and rest, recorded in a progression ledger
- durable narrative state for refs, relationships, consequences, threads, and narrative influence
- durable turn identities linked to policy versions
- owner-facing `/audit` and `/explain-turn` explanations without exposing hidden rulings during play
- pack-scoped rules and compendium indexing with exact lookup, FTS search, structured filtering, relationship traversal, and play-bundle assembly
- bounded capability families with shipped foundations for `rules_compendium_access`, `advancement_derived_actor_state`, `owned_runtime_collections`, and `entity_instantiation`
- runtime-owned item/prepared-power state and light encounter-entity instantiation wired through explicit runtime subjects
- local campaign drafting and canon promotion through the built-in studio flow
- author-facing `npm run module:check -- ...` plus authoring-only `examples/` validated against shipped primitives
- terminal-independent use cases (`libs/play/`) with the ink TUI as a thin app on top (`apps/tui/`), explicit campaign/session lifecycle, and persistent live sessions
- checkpoint, event-log, and scene-state recovery

## Architecture

The repo is an [Nx](https://nx.dev) workspace of TypeScript projects. Runnable programs live in `apps/`: the ink TUI (`apps/tui/`), the MCP stdio server (`apps/mcp-server/`), which an MCP client starts to play with its own model as the GM, and the module checker (`apps/module-check/`). The code lives in `libs/`, one library per bounded context (audit, rules, characters, combat, checks, campaigns, narrative, game-systems and play), plus `core` and `shared` and the system-specific plugins in `libs/plugins/`.

Each library is a NestJS module, and each app runs on a Nest application context of its own root module. Inside a library the code sits in four layers, `domain/`, `application/`, `infrastructure/` and `presenters/mcp/`, and lint enforces both which project may import which and the direction between layers. Every context follows CQRS: each write is a command, each read a query, with the rules in aggregates, entities and value objects; a session's combat is an event-sourced aggregate. Persistence is Drizzle on SQLite, with the migrations in `libs/core/src/database/migrations/`. The GM's tools are methods of tool classes in each library's `presenters/mcp/`, served in process to the live session's GM and over stdio by the MCP server.

Each app is bundled with rolldown into `apps/<app>/dist/` and runs from that bundle. Nx runs every script as a cached target: `npx nx test @storywarden/combat` runs the specs of one library, and arguments after `--` go to Vitest, with paths relative to the project (`npx nx test @storywarden/core -- src/mcp -t 'binds each tool'`).

- `docs/architecture/overview.md`: the runtime shape, the subsystems and who owns which data
- `docs/architecture/design.md`: the code design, from the Nx layout and the layer rule to NestJS modules, CQRS, persistence, the MCP tools, the tests and the toolchain
- `docs/architecture/invariants.md`: the constraints that must hold
- `docs/architecture/ai-adapters.md`: how to add an AI provider next to the OpenAI and Claude adapters

## Limits And Next Steps

What is not done yet:

- D&D content beyond the `dnd5e-basic` slice: more classes, species, backgrounds, spells, monsters, items and progression
- manual live-play proof of the `dnd5e-basic` slice through the GM runtime
- a live call through the Claude or OpenAI API runtime: their specs run on fake clients so far
- broader D&D semantics such as spellbooks and known-spell classes, attunement, charges, containers and full condition automation
- vector retrieval
- loading code that a system module ships at runtime: `libs/plugins/` holds only built-in provider code, compiled into the apps

The next step is to validate the `dnd5e-basic` slice in live play, then grow its content. `docs/roadmap.md` has the order.

## Documentation

- `docs/current-state.md`: what the app can do today, and its limits
- `docs/roadmap.md`: what comes next
- `docs/testing.md`: the test layout, the test helpers and the targeted runs
- `docs/architecture/`: the architecture documents listed above
- `docs/playing-in-claude-desktop.md`: the player guide for the Claude Desktop extension: installing, playing, what stays hidden, where the data lives and how to back it up
- `docs/claude-desktop-extension.md`: how the MCP server ships as a one-click Claude Desktop extension: the spike that checked it, and the extension `pack-extension` packs
- `systems/README.md`: how system modules are laid out and authored
- `CLAUDE.md` (`AGENTS.md` links to it): instructions for coding agents working in this repo

`docs/how-it-was-built.md` tells how the project was built. The dated documents in `docs/history/` are its historical design records; their paths and names are those of their time.
