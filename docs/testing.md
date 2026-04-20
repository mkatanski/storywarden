# Testing Guide

## Full Verification

Run these before claiming a change is complete:

- `npm run check`
- `npm test`

If you are running verification from repo root while extra git worktrees exist under `.worktrees/`, prefer:

- `./node_modules/.bin/vitest run --exclude '.worktrees/**'`

## Fast Targeted Verification

### Bootstrap / Session Flow

- `npm test -- tests/app/live-session.test.ts tests/gm/codex-gm.test.ts`

### System Modules

- `npm test -- tests/modules/discovery.test.ts tests/modules/module-loader.test.ts`
- `npm run module:check -- reference-adventure@0.1.0`

### Policy / Prompts

- `npm test -- tests/policy/policy-loader.test.ts tests/prompts/prompt-resolver.test.ts tests/gm/codex-gm.test.ts`

### Rules Lookup

- `npm test -- tests/rules/rules-service.test.ts`

### Event Log / Audit

- `npm test -- tests/memory/event-log.test.ts tests/audit/turn-audit.test.ts tests/app/live-session.test.ts`

### Narrative State

- `npm test -- tests/narrative-state/*.test.ts tests/engine/narrative-tool-adapter.test.ts tests/app/live-session.test.ts`

## When To Add Tests

Add or update tests when changing:

- bootstrap wiring
- module loading
- path containment
- prompt resolution
- policy loading
- rules lookup semantics
- event-log shape
- audit behavior
- narrative-state resolution and packet projection
- module authoring validation and example execution

## High-Value Regression Areas

- cross-system rules leakage
- path traversal through ids or locale
- missing pinned policy files
- prompt fallback order
- `/audit` durability after many public events
- narrative influence explanation linkage
- authoring-only `examples/` staying out of runtime boot
