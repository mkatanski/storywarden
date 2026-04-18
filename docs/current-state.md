# Current State

## Summary

`codex-dm` currently has a finished platform `v1` and an unfinished first real game system.

The platform can:

- run a persistent live GM session through Codex SDK
- keep durable state in SQLite
- load one pinned system module per campaign
- load file-backed prompt fragments and campaign policy
- expose deterministic tools through a local MCP bridge
- keep an event log, checkpoints, recaps, and owner audit metadata

The platform cannot yet:

- run a full D&D game with structured character sheets and combat
- enforce class, spell, monster, and resource mechanics for D&D

## What Exists Today

### Runtime

- `src/app/bootstrap.ts`
- `src/gm/codex-gm.ts`
- `src/mcp/server.ts`

### Persistence

- SQLite migrations under `src/db/migrations/`
- repositories under `src/db/repositories/`
- event log, recap, checkpoint, and scene recovery

### System Module Support

- versioned modules in `systems/<system-id>/<version>/`
- declarative module loading and validation
- example system: `systems/example-fantasy/0.2.0/`

### Prompt And Policy Support

- campaign policy files: `campaigns/<campaign-id>/policy/policy.vN.yaml`
- prompt fragment resolution with locale fallback
- campaign prompt overrides on disk

### Audit Support

- visibility values: `public`, `gm_hidden`, `owner_audit`, `reveal_later`
- `/audit` command for owner-visible hidden mechanics

## Important Limits

- only the example fantasy module exists right now
- the repo is system-agnostic by architecture, but not stocked with real systems yet
- the D&D module is the next major milestone
- vector retrieval is intentionally postponed

## Next Recommended Milestone

Build the first playable D&D module in `systems/`.

Recommended path:

1. create a `dnd5e-basic` or similar system folder
2. define structured sheet/resource/effect schemas
3. encode core D&D mechanics declaratively
4. add D&D-specific prompts in `prompts/en/` and `prompts/pl/`
5. add deterministic tests from actual rule examples

## Where To Start In A Fresh Session

Read in this order:

1. `AGENTS.md`
2. `README.md`
3. `docs/architecture/overview.md`
4. `docs/architecture/invariants.md`
5. `docs/roadmap.md`
