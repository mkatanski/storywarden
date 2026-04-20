# Platform Readiness Epics

## Purpose

This document is the source of truth for the platform work that must happen before building the first real D&D system module in `systems/`.

Note: Epic 1, Epic 2, Epic 3, and the policy/audit work were implemented after the original draft. The status labels below reflect the current codebase, not the original planning snapshot.

These are not module-authoring tasks. They are platform epics. The goal is to make `codex-dm` capable of supporting the kind of DM behavior described in the long D&D example:

- hidden DCs and hidden rolls
- ability checks with modifiers and proficiency
- advantage and disadvantage
- passive checks
- travel pace and time handling
- spell/resource accounting
- rests, recovery, and conditions
- combat order and action economy
- fail-forward and other table-style judgment policies
- richer behind-the-screen auditability

The D&D module should start only after these epics are either complete or intentionally cut.

## Epic 0: Platform Baseline

Status: done

This is the foundation already shipped on `main`.

Includes:

- Codex SDK live GM runtime
- deterministic MCP bridge
- SQLite persistence
- system modules
- campaign policy and prompt layering
- event log, checkpoints, recap, and `/audit`

This epic exists for context only. The remaining epics below are the actual pre-D&D backlog.

## Epic 1: Character Runtime And Sheet Model

### Why

The current runtime only has lightweight character summaries. A D&D-grade GM needs structured character state that the engine can reason about.

### Platform Capabilities To Add

- generic character-sheet envelope plus module-defined body
- derived values support
- persistent resources beyond HP
- support for proficiencies, tags, notes, and bounded metadata

### Minimum Outcome

The platform can load, validate, persist, and query a rich character sheet without hardcoding D&D into the core.

### Examples Of What This Enables

- ability modifiers
- proficiency bonus
- saving throws
- skills
- AC, speed, hit dice
- spell slots

### Still Out Of Scope

- actual D&D classes, spells, and monsters as content

## Epic 2: Resolution Engine

### Why

The platform needs more than generic `roll_dice`. It needs a reusable mechanical resolution layer that system modules can drive.

### Platform Capabilities To Add

- check resolution primitives
- save resolution primitives
- attack resolution primitives
- contested/opposed roll support
- DC handling with visibility metadata
- nat-1 / nat-20 policy hooks where relevant

### Minimum Outcome

The engine can resolve structured mechanical events and produce durable outputs the GM can narrate from.

### Examples Of What This Enables

- `1d20 + ability + proficiency`
- hidden DCs
- public vs hidden roll decisions
- “success”, “failure”, “success with cost”

## Epic 3: Advantage, Passive, And Auto-Resolution Semantics

### Why

The DM example depends heavily on not rolling when a passive score is enough and on granting advantage from fiction.

### Platform Capabilities To Add

- advantage / disadvantage as first-class resolution modifiers
- cancellation rules
- passive score support
- auto-success / auto-notice resolution paths
- “no roll required” outcomes with clear reason codes

### Minimum Outcome

The runtime can distinguish:

- explicit roll
- hidden roll
- passive detection
- automatic success from competence or circumstances

## Epic 4: Resource, Effect, And Recovery Engine

Status: done

### Why

A real campaign DM needs persistent resources and effects, not only scene notes and HP.

### Platform Capabilities To Add

- generic resources with current/max semantics
- effect/condition storage
- durations and expiry
- concentration-style single-slot effects
- rest/recovery hooks
- recovery policies with time requirements

### Minimum Outcome

The engine can account for:

- spell slots
- hit dice
- exhaustion-like states
- ongoing conditions
- rest-based recovery

## Epic 5: Combat, Initiative, And Time Model

Status: done

### Why

The current scene state is too shallow for combat or meaningful overland/exploration timing.

### Platform Capabilities To Add

- combatant roster
- initiative order
- turn/round lifecycle
- action/reaction/bonus-action style action slots
- clock/travel/time progression
- travel pace and rest timing support

### Minimum Outcome

The engine can drive turn order, time passage, and combat/exploration cadence in a durable way.

### Examples Of What This Enables

- 6-second rounds
- one-hour short rests
- eight-hour long rests
- travel pace impacts on detection/perception

## Epic 6: Table-Style And DM Judgment Policy

### Why

The DM example is not only about rules. It is also about judgment:

- when to call for a roll
- how generous to be with information
- how strong fail-forward should be
- whether pacing should be forgiving

### Platform Capabilities To Add

- richer policy schema
- policy-enforced vs prompt-guided distinction
- no-roll criteria support
- success-with-cost / partial-information consequence categories
- reward/inspiration hooks
- safety-valve / retreat policy hooks

### Minimum Outcome

The platform can support different DM styles without rewriting the whole prompt stack each time.

## Epic 7: Narrative Consequence And Relationship State

Status: done

### Why

The DM example explicitly tracks narrative investment turning into later mechanical benefits.

### Platform Capabilities To Add

- lightweight relationship or affinity state
- narrative flags that can later influence resolution
- GM-visible but player-hidden causal links
- promotion from narrative history into mechanical context

### Minimum Outcome

The system can remember “you earned advantage through prior play” in a structured, inspectable way.

## Epic 8: Explainability And Behind-The-Screen Audit

### Why

The platform already has basic visibility plumbing, but the DM example assumes richer explainability:

- what DC was chosen
- why advantage was granted
- when a passive score was used
- whether fail-forward changed the consequence

### Platform Capabilities To Add

- richer non-public event kinds
- turn-level explanation summaries
- more structured owner audit entries
- durable linkage between mechanical decision and narrative outcome

### Minimum Outcome

An owner can inspect why the DM made a ruling without ruining secrecy during play.

## Epic 9: Module Authoring Support

Status: done

### Why

Before writing a real D&D module, the platform should make module authoring practical and testable.

### Delivered Surface

The shipped platform now includes:

- the repo-local `npm run module:check -- <system-id>[@<version>]` workflow
- shared module validation for runtime loading and author checks
- authoring-only `examples/` executed through the shared module example harness
- the minimal smoke pack at `systems/example-fantasy/0.2.0/`
- the richer reference pack at `systems/reference-adventure/0.1.0/`

### Minimum Outcome

Writing `systems/dnd5e-basic/...` becomes a bounded data-authoring effort instead of open-heart surgery on the runtime.

## Exit Criteria Before Starting D&D

The platform is ready for the first serious D&D module when:

- rich character sheets are supported
- structured resolution primitives exist
- advantage/passive/no-roll paths exist
- resources/effects/recovery exist
- combat/time state exists
- DM judgment policy is richer than the current minimal schema
- behind-the-screen audit can explain hidden rulings
- module authoring feels like system work, not platform surgery

## Recommended Build Order

1. Epic 1: Character Runtime And Sheet Model
2. Epic 2: Resolution Engine
3. Epic 3: Advantage, Passive, And Auto-Resolution Semantics
4. Epic 4: Resource, Effect, And Recovery Engine
5. Epic 5: Combat, Initiative, And Time Model
6. Epic 6: Table-Style And DM Judgment Policy
7. Epic 8: Explainability And Behind-The-Screen Audit
8. Epic 7: Narrative Consequence And Relationship State
9. Epic 9: Module Authoring Support
10. Only then start the D&D module

## Notes

- This document is intentionally platform-only.
- D&D content authoring belongs in a separate planning pass after these epics are narrowed into actual implementation plans.
- Some epics can overlap, but they should not be collapsed into one giant implementation batch.
