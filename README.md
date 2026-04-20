# Codex DM

Local terminal-first AI dungeon master built with TypeScript, SQLite, the Codex SDK, and a local MCP tool bridge for deterministic game state.

## Commands

- `npm install`
- `npm run dev`
- `npm run module:check -- reference-adventure@0.1.0`
- `npm test`
- `npm run check`

In the live REPL:

- `/campaign <theme>` drafts a local campaign and promotes it to canon
- `/character list` shows campaign character summaries
- `/character import <template-id>` copies a library template into the campaign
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

## Environment

- `CODEX_DM_PROVIDER` defaults to `codex_subscription`
- `OPENAI_API_KEY` is only required when `CODEX_DM_PROVIDER=openai_api`
- `OPENAI_MODEL` defaults to `gpt-5.4`
- `OPENAI_REASONING_EFFORT` defaults to `xhigh`
- `CODEX_DM_DATA_DIR` defaults to `.codex-dm-data`

See `docs/billing-and-auth.md` for the exact split between ChatGPT subscription-backed Codex usage and API-key-backed usage.
See `docs/distribution-notes.md` for repository-distribution guardrails and the user-owned-auth requirement.

## V1 Features

- Codex SDK live GM runtime with local subscription or API-backed auth
- deterministic local MCP tool bridge for rules, scene state, dice, and checkpoints
- SQLite source of truth
- versioned system modules loaded from `systems/<system-id>/<version>/`
- per-campaign module pinning, locale, versioned policy files, and next-turn policy activation
- campaign prompt overrides with locale fallback to module prompt fragments
- durable turn identities linked to policy versions
- owner-facing `/audit` and `/explain-turn` explanations without exposing hidden rulings during play
- durable narrative state for relationships, consequences, and threads with visibility-aware audit support
- module-backed rules indexing with FTS search
- dedicated progression-ledger-driven cadence for combat, time, travel, and rest hooks
- terminal REPL with a persistent live session
- checkpoint, event-log, and scene-state recovery
- local campaign draft generation with canon promotion

System modules are authored and validated directly in `systems/<system-id>/<version>/`.
The repo ships a minimal smoke pack at `systems/example-fantasy/0.2.0/` and a richer
reference pack at `systems/reference-adventure/0.1.0/`. Only the reference pack uses
authoring-only `examples/` files that run through the shared module example harness.
