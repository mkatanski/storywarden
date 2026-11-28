# Platform Readiness Epics

## Purpose

This document is a record of completed work. It tracked the platform epics required before building the first real D&D module; all of them are done on `main`, and the first D&D module slice has been built on top of them. `docs/current-state.md` describes the app as it is, and `docs/roadmap.md` what comes next.

## Completion Summary

All pre-D&D platform epics are now done:

- Epic 0: Platform Baseline
- Epic 1: Character Runtime And Sheet Model
- Epic 2: Resolution Engine
- Epic 3: Advantage, Passive, And Auto-Resolution Semantics
- Epic 4: Resource, Effect, And Recovery Engine
- Epic 5: Combat, Initiative, And Time Model
- Epic 6: Table-Style And DM Judgment Policy
- Epic 7: Narrative Consequence And Relationship State
- Epic 8: Explainability And Behind-The-Screen Audit
- Epic 9: Module Authoring Support

This means the repo now has the generic mechanics and authoring surface needed to start the first serious D&D module.

## Epic Archive

### Epic 0: Platform Baseline

Status: done

Delivered:

- Codex SDK live GM runtime
- deterministic MCP bridge
- SQLite persistence
- system modules
- campaign policy and prompt layering
- event log, checkpoints, recap, and `/audit`

### Epic 1: Character Runtime And Sheet Model

Status: done

Delivered:

- module-owned character sheets with a stable runtime envelope
- prompt-assisted character creation
- campaign-bound character instances
- YAML export/reload plus runtime reconciliation

### Epic 2: Resolution Engine

Status: done

Delivered:

- structured check, save, attack, and contest resolution
- visibility-aware target/DC handling
- durable resolution results suitable for narration and audit

### Epic 3: Advantage, Passive, And Auto-Resolution Semantics

Status: done

Delivered:

- advantage/disadvantage handling
- passive and auto-resolution paths
- explicit source-of-resolution semantics
- no-roll and success-with-cost support

### Epic 4: Resource, Effect, And Recovery Engine

Status: done

Delivered:

- generic resources with current/max semantics
- effect state and exclusivity handling
- duration and expiry support
- module-defined recovery application

### Epic 5: Combat, Initiative, And Time Model

Status: done

Delivered:

- combat and time recorded in a progression ledger
- encounter roster and initiative order
- turn/round lifecycle
- action-slot state
- travel pace and rest windows

### Epic 6: Table-Style And DM Judgment Policy

Status: done

Delivered:

- richer fixed campaign policy schema
- versioned activation lifecycle
- engine-policy vs prompt-guided policy split
- operator-facing policy commands

### Epic 7: Narrative Consequence And Relationship State

Status: done

Delivered:

- campaign-valid narrative refs
- relationship, consequence, and thread state
- bounded narrative packet projection
- auditable narrative influence linkage

### Epic 8: Explainability And Behind-The-Screen Audit

Status: done

Delivered:

- durable turn explanations
- state-linked hidden decision records
- `/audit`
- `/explain-turn`
- narrative influence explanation linkage

### Epic 9: Module Authoring Support

Status: done

Delivered:

- `npm run module:check -- <system-id>[@<version>]`
- shared module validation for runtime and author checks
- authoring-only `examples/` run against real primitives
- minimal smoke pack and richer reference pack

## What This Means Practically

The platform can now support:

- persistent campaign play
- deterministic mechanics
- policy-controlled GM behavior
- auditability of hidden decisions
- module-defined resources, effects, combat and time, and narrative state
- author-facing module validation and examples

Since these epics closed, four D&D-module platform and runtime epics have also
landed on `main`, followed by the first D&D module slice:

- `Platform capability model`
- `Rules and compendium foundation`
- `Derived values and progression`
- `Inventory, powers, and creatures runtime support`
- `First dnd5e-basic module slice`: `systems/dnd5e-basic/1.0.0/`, Fighter and
  Cleric at levels 1-3

The repo still cannot claim a finished D&D game: `dnd5e-basic` is a narrow,
SRD-backed slice, not a complete D&D implementation.

## What Comes Next

The next work is live-play proof of the `dnd5e-basic` slice through the GM
runtime, then more D&D content on the same capability families.
`docs/roadmap.md` holds the order.
