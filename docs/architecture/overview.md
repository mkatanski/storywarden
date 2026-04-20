# Architecture Overview

## Runtime Shape

The product uses one authoritative GM runtime for narration and pacing, with deterministic local tools for persistent mechanics and state.

High-level loop:

1. terminal input arrives in `src/app/bootstrap.ts`
2. bootstrap loads campaign, pinned system module, policy, and prompt bundle
3. bootstrap assembles a context packet
4. Codex GM runs with prompt fragments plus live context
5. Codex calls deterministic MCP tools when mechanics or durable state are involved
6. tool results persist to SQLite
7. output is returned to the terminal

## Major Subsystems

### Live App

- `src/app/bootstrap.ts`
- `src/terminal/repl.ts`
- `src/terminal/commands.ts`

Responsibilities:

- session boot
- command handling
- context assembly
- campaign draft generation
- `/rules`, `/checkpoint`, `/audit`

### GM Runtime

- `src/gm/codex-gm.ts`
- `src/gm/instructions.ts`
- `src/gm/types.ts`

Responsibilities:

- Codex SDK thread setup
- GM instruction assembly
- MCP server configuration
- workspace creation for the Codex runtime

### Deterministic Engine

- `src/engine/tool-registry.ts`
- `src/engine/persistent-tool-registry.ts`
- `src/engine/checkpoints.ts`
- `src/engine/dice.ts`
- `src/narrative-state/`

Responsibilities:

- dice
- scene state
- checkpoints
- rules lookup
- deterministic state mutation
- bounded narrative context assembly

### Module System

- `src/modules/discovery.ts`
- `src/modules/module-loader.ts`
- `src/modules/module-root.ts`
- `src/modules/types.ts`

Responsibilities:

- discover installed systems
- validate module manifests and rule files
- contain module roots inside `systems/`

### Policy And Prompts

- `src/policy/`
- `src/prompts/`

Responsibilities:

- load versioned campaign policy
- resolve layered prompt fragments
- keep locale and DM-style files outside code

### Persistence And Audit

- `src/db/`
- `src/memory/`
- `src/audit/`

Responsibilities:

- SQLite schema and repositories
- event log and context packet
- owner-visible hidden mechanics
- narrative ref catalog plus current-state tables

## Data Ownership

### SQLite Owns

- campaigns
- sessions
- scene state
- character summaries
- canon entries
- checkpoints
- event log
- indexed rules sections

### Files Own

- system modules
- prompt fragments
- campaign policy files
- campaign draft artifacts

## Prompt Resolution

Prompt fragments resolve in this order:

1. campaign override
2. system locale fragment
3. system default locale fragment

This applies to GM contract, narration, and rules/rulings fragments.

## Policy Resolution

Each campaign stores an active policy version in the database. The matching file is loaded from:

- `campaigns/<campaign-id>/policy/policy.vN.yaml`

Policy controls objective runtime settings such as DC display and hidden rolls, and also prompt-guided settings such as fail-forward and DM style.

## Rules Lookup

Rules are indexed from the active module into SQLite FTS. Searches must remain scoped to the active pack id to avoid cross-system leakage.

## Audit Model

Every event log entry carries a visibility tag:

- `public`
- `gm_hidden`
- `owner_audit`
- `reveal_later`

`/audit` should surface durable non-public entries for the current session.
