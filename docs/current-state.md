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
- project live resource state into dedicated runtime tables
- store and mutate ongoing effects and conditions durably
- evaluate expiry from explicit progression context
- validate and apply module-defined recoveries
- drive combat and cadence through a dedicated progression ledger plus projected cadence state
- expose cadence state separately from scene framing in the GM runtime
- persist typed narrative relationship, consequence, and thread state
- register campaign-valid NPC and location narrative refs
- promote bounded narrative state into the GM context packet
- link narrative influence to owner-facing turn explanations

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
- narrative ref catalog plus current-state tables

### System Module Support

- versioned modules in `systems/<system-id>/<version>/`
- declarative module loading and validation
- author-facing `npm run module:check -- ...`
- authoring-only `examples/` validated and executed against real shipped primitives
- minimal smoke pack: `systems/example-fantasy/0.2.0/`
- richer reference pack: `systems/reference-adventure/0.1.0/`

### Prompt And Policy Support

- campaign policy files: `campaigns/<campaign-id>/policy/policy.vN.yaml`
- richer fixed table-style policy schema with versioned activation
- minimal operator policy commands for show, diff, set, and activate
- prompt fragment resolution with locale fallback
- campaign prompt overrides on disk

### Audit Support

- visibility values: `public`, `gm_hidden`, `owner_audit`, `reveal_later`
- durable turn ids linked to policy versions
- `/audit` for structured hidden decision summaries
- `/explain-turn` for one-turn owner explanations

## Important Limits

- the repo is still system-agnostic by architecture
- the shipped packs are a minimal smoke pack plus one richer reference pack
- the D&D module is still the next major content milestone
- vector retrieval is intentionally postponed

## Next Recommended Milestone

Do not jump straight into the D&D module.

The next milestone is to close the remaining platform-mechanics gaps first, then build the D&D module on top of that platform.

That work is tracked in:

- `docs/platform-readiness-epics.md`

## Where To Start In A Fresh Session

Read in this order:

1. `AGENTS.md`
2. `README.md`
3. `docs/architecture/overview.md`
4. `docs/architecture/invariants.md`
5. `docs/platform-readiness-epics.md`
6. `docs/roadmap.md`
