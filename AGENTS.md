# Codex DM Repo Guide

## Project

`codex-dm` is a local, terminal-first AI dungeon master platform built with:

- TypeScript
- SQLite
- Codex SDK
- a local MCP server for deterministic tools

The core product goal is one strong GM voice on top of deterministic mechanics, persistent state, and auditable tool use.

## Current Status

Platform `v1` is implemented on `main`.

What is done:

- Codex SDK live GM runtime
- deterministic MCP tool bridge
- SQLite persistence
- versioned system modules in `systems/<system-id>/<version>/`
- campaign pinning to one exact system module version
- file-backed campaign policy and prompt override loading
- owner audit plumbing and `/audit`

What is not done yet:

- the first full playable D&D system module
- structured D&D character sheets, combat, spells, monsters, and progression
- vector retrieval
- plugin/hybrid system-module execution

Do not describe the repo as having a finished D&D game. It has a finished platform for one.

## Core Invariants

- One campaign pins exactly one `systemModuleId` and one exact `systemModuleVersion`.
- Prompts live outside code and resolve in this order:
  - campaign override
  - system locale
  - system default locale
- Campaign policy is file-backed and versioned.
- Durable mechanics and state changes go through deterministic tools.
- Rules lookups must stay scoped to the active module pack.
- Missing pinned policy files for existing campaigns are an error.
- Filesystem-derived ids and locale segments must be validated before path use.
- Hidden mechanics must be persisted with visibility metadata and remain available to `/audit`.

## Key Paths

- `src/app/bootstrap.ts`: live session bootstrapping and command loop
- `src/gm/`: Codex GM runtime and instruction assembly
- `src/mcp/server.ts`: local MCP stdio server
- `src/engine/persistent-tool-registry.ts`: persistent deterministic tool wiring
- `src/modules/`: system module discovery, loading, and containment
- `src/policy/`: campaign policy schema and loader
- `src/prompts/`: prompt fragment resolution
- `src/memory/`: context packet and event log
- `src/audit/`: visibility and owner-audit helpers
- `systems/`: versioned game systems
- `tests/`: regression and integration coverage

## How To Work Safely

- Preserve the separation between storytelling and mechanics.
- Keep system-specific behavior in system modules, not in core runtime code.
- If you change bootstrap, also inspect:
  - `tests/app/live-session.test.ts`
  - `tests/gm/codex-gm.test.ts`
- If you change rules lookup behavior, inspect:
  - `tests/rules/rules-service.test.ts`
  - `tests/app/live-session.test.ts`
- If you change prompt or policy loading, inspect:
  - `tests/policy/policy-loader.test.ts`
  - `tests/prompts/prompt-resolver.test.ts`
  - `tests/gm/codex-gm.test.ts`
- If you change event-log or audit behavior, inspect:
  - `tests/memory/event-log.test.ts`
  - `tests/audit/turn-audit.test.ts`
  - `tests/app/live-session.test.ts`

## Verification

Run these before claiming completion:

- `npm run check`
- `npm test`

For smaller changes, run the relevant targeted tests too.

## Important Docs

- `README.md`
- `docs/current-state.md`
- `docs/architecture/overview.md`
- `docs/architecture/invariants.md`
- `docs/testing.md`
- `docs/billing-and-auth.md`
- `docs/distribution-notes.md`
- `docs/codex-runtime-notes.md`
- `docs/platform-readiness-epics.md`
- `docs/reference/dm-toolkit-reference.md`
- `docs/roadmap.md`
- `docs/superpowers/specs/2026-04-18-codex-dm-design.md`
- `docs/superpowers/specs/2026-04-18-codex-dm-system-modules-design.md`

## Not Yet Worth Adding

There are no repo-specific custom Codex skills yet. Add them only after repeated workflows emerge, for example:

- adding a new system module
- extending deterministic tools end-to-end
- changing policy fields end-to-end
