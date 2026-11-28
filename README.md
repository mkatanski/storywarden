# Codex DM

Local terminal-first AI dungeon master built with TypeScript, SQLite, the Codex SDK, and a local MCP tool bridge for deterministic game state.

## Commands

Requires Node.js 22 or newer. `.nvmrc` pins the development version, so `nvm use` picks it up.

- `npm install`
- `npm run dev` (builds the TUI and the MCP server, then starts the TUI)
- `npm run module:check -- reference-adventure@0.1.0`
- `npm test`
- `npm run check`
- `npm run lint`
- `npm run format` (or `npm run format:check`)

The repo is an [Nx](https://nx.dev) workspace: the apps live in `apps/` and the code, by bounded context, in libraries in `libs/`, with each spec next to the code it tests. The scripts above run Nx targets: each app is bundled with rolldown into `apps/<app>/dist/`, and the apps run from their bundles. `npx nx run-many -t lint typecheck test e2e build check-modules` runs every check at once, and `npx nx test @storywarden/combat` the specs of one library. Arguments after `--` go to Vitest, with paths relative to the project: `npx nx test @storywarden/core -- src/mcp -t 'binds each tool'`.

CI runs Prettier and those Nx targets on pull requests to `main` (the tasks a change affects) and on pushes to `main` (all of them).

`main` only changes through squash-merged pull requests. After cloning, run `git config core.hooksPath .githooks` once to enable the `pre-push` hook that blocks pushes to `main`.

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
- `/audit` shows structured hidden-mechanics explanations for the current session
- `/explain-turn <turn-id|latest>` explains one recorded turn with its captured policy version
- `/quit` exits the session

The TUI takes over the terminal with an alternate screen buffer and handles the mouse itself: the wheel scrolls the chat, click-drag highlights text across messages, and on release the selection is copied to your clipboard via OSC 52. While the TUI is running your terminal's native click-drag selection and `Cmd+f` search are suspended — `Ctrl+End` jumps to the latest message, `Ctrl+Home` scrolls to the oldest, `PgUp`/`PgDn` move by half a screen. Inside tmux set `set -g mouse on` for wheel events to reach the TUI. Input submits on Enter, Shift/Alt+Enter inserts a newline, `Ctrl+C` exits. While the GM is thinking, the first `Ctrl+C` only shows a hint, because the running GM turn cannot be cancelled; a second `Ctrl+C` before the GM answers force-exits without waiting for it.

## Environment

- `CODEX_DM_PROVIDER` defaults to `codex_subscription`
- `OPENAI_API_KEY` is only required when `CODEX_DM_PROVIDER=openai_api`
- `OPENAI_MODEL` defaults to `gpt-6.2-sol`
- `OPENAI_REASONING_EFFORT` defaults to `medium`; it accepts the levels `@openai/codex-sdk` knows (`minimal`, `low`, `medium`, `high`, `xhigh`, `max`, `ultra`, `persistent`), but each model supports only some of them
- `CODEX_DM_DATA_DIR` defaults to `.codex-dm-data`

A value a variable does not take stops the app at startup with an error that names the variable and the values it accepts.

### Local database

Campaign state lives in `codex-dm.sqlite` inside the data directory. The TUI and the MCP server process the GM's tools run in write to it at the same time, so it uses SQLite's write-ahead log: while either runs, `codex-dm.sqlite-wal` and `codex-dm.sqlite-shm` sit next to it, and they go away when the last connection closes. Before the first public release the migration history was squashed into one baseline (`libs/core/src/database/migrations/20261128124509_baseline/migration.sql`), so a database created before that change cannot be upgraded. The app refuses to open it and names the file. Delete that file, or the whole data directory to also drop the campaign files that belonged to it, and start again.

The migrations are Drizzle's, in drizzle-kit's folder format, and each one applied is recorded in the database's `__drizzle_migrations` table. A database from before Drizzle took over, whose history is the baseline in `schema_migrations`, is adopted the first time a newer version opens it: the baseline is recorded as applied and no data changes. A version of the app from before that change can no longer open an adopted database; it fails with `table campaigns already exists` and changes no data. A database that a newer version migrated is refused with an error that names its unknown migrations.

### Default model

The default is `gpt-6.2-sol` with `medium` reasoning effort, chosen on 2026-11-25 from the model catalog of the Codex CLI bundled with `@openai/codex-sdk` 0.172. Game mechanics run in deterministic MCP tools, so a GM turn needs reliable tool use and good prose more than maximum reasoning. `gpt-6.2-sol` is the catalog's fast default model, and `medium` keeps turns responsive and cheaper than the previous `gpt-5.4` + `xhigh` default (`gpt-5.4` is no longer in the catalog).

For richer narrative judgment, set `OPENAI_MODEL=gpt-6.2-astra` (the most capable model, slower, 272k context instead of 500k) or raise `OPENAI_REASONING_EFFORT`. Both cost more per turn. `npx codex debug models` lists the models and reasoning levels the bundled Codex CLI knows.

See `docs/billing-and-auth.md` for the exact split between ChatGPT subscription-backed Codex usage and API-key-backed usage.
See `docs/distribution-notes.md` for repository-distribution guardrails and the user-owned-auth requirement.

## Features

- Codex SDK live GM runtime with local subscription or API-backed auth
- deterministic local MCP tool bridge for rules, compendium, scene state, checkpoints, characters, mechanics, cadence, and narrative state
- SQLite source of truth
- versioned system modules loaded from `systems/<system-id>/<version>/`
- per-campaign module pinning, locale, versioned policy files, and next-turn policy activation
- campaign prompt overrides with locale fallback to module prompt fragments
- prompt-assisted character creation plus campaign-bound YAML export/reload
- generic resolution primitives for checks, saves, attacks, and contests
- passive, hidden-roll, auto-resolution, and success-with-cost semantics
- persistent resources, effects, recoveries, and progression-aware expiry
- progression-ledger-driven cadence for combat, initiative, time, travel, and rest hooks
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

System modules are authored and validated directly in `systems/<system-id>/<version>/`.
The repo ships a minimal smoke pack at `systems/example-fantasy/0.2.0/` and a richer
reference pack at `systems/reference-adventure/0.1.0/`. Only the reference pack uses
authoring-only `examples/` files that run through the shared module example harness.

## Next Steps

The platform is ready for the first serious game module.

What is not in the repo yet:

- a real D&D rules/content module
- D&D classes, species, items, spells, monsters, and starter adventure content
- the authored `dnd5e-basic` module that uses the shipped runtime seams
- broader D&D-specific long-tail semantics such as spellbooks, attunement,
  charges, and containers

The next recommended steps are:

1. lock the first playable D&D slice
2. scaffold `systems/dnd5e-basic/1.0.0/`
3. author a starter playable rules/content slice on top of the shipped
   capability families
4. run end-to-end campaign validation and live-play proof with sample
   characters and encounters
