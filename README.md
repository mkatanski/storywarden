# Codex DM

Local terminal-first AI dungeon master built with TypeScript, SQLite, the Codex SDK, and a local MCP tool bridge for deterministic game state.

## Commands

- `npm install`
- `npm run dev`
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
- `/audit` shows hidden-mechanics audit entries recorded for the current session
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
- per-campaign module pinning, locale, and versioned policy files
- campaign prompt overrides with locale fallback to module prompt fragments
- owner-audit visibility metadata for hidden mechanics and later inspection via `/audit`
- module-backed rules indexing with FTS search
- terminal REPL with a persistent live session
- checkpoint, event-log, and scene-state recovery
- local campaign draft generation with canon promotion
