# DM Toolkit Reference

## Purpose

This document captures the target DM behavior and behind-the-screen toolkit the platform should eventually support.

It is not the source of truth for 5e rules text. It is a product reference for:

- what a strong DM should be able to do
- what kinds of mechanics the platform must support
- what kinds of judgment policies the GM runtime should express

Use this alongside:

- `docs/history/platform-readiness-epics.md`
- `docs/architecture/invariants.md`

## Formal Mechanics The Platform Must Eventually Support

These are the concrete tabletop features the runtime should be able to host once the proper system module exists.

### Ability Checks And DCs

Target behavior:

- resolve `d20 + modifier + proficiency` style checks
- support hidden DCs
- classify outcomes clearly enough for narration
- support difficulty ranges such as easy/medium/hard when the system module defines them

Why it matters:

- this is the backbone of most non-combat play

### Advantage And Disadvantage

Target behavior:

- roll twice and take highest / lowest
- cancel opposing states cleanly
- support fiction-driven grants such as tools, preparation, relationship state, or environment

Why it matters:

- a lot of good DMing turns narrative setup into better odds

### Passive Scores

Target behavior:

- support passive detection or automatic awareness thresholds
- allow “no roll required” resolution when competence already covers the situation

Why it matters:

- good DMs do not roll for everything

### Travel Pace And Time

Target behavior:

- model overland pace and its effects
- tie travel choices to detection, stealth, fatigue, or time cost when a system defines them

Why it matters:

- this is part of exploration play, not only bookkeeping

### Spell Resources

Target behavior:

- distinguish unlimited effects from limited resources
- support slot/resource spending
- support ritual-like alternative cast modes where a system defines them

Why it matters:

- the platform needs real resource accounting, not only narration

### Recovery

Target behavior:

- short-rest / long-rest style recovery hooks
- time requirements
- partial recovery rules
- exhaustion or similar recovery effects

Why it matters:

- campaign pacing and attrition depend on this

### Nat 1 / Nat 20 / Crit Semantics

Target behavior:

- handle special roll semantics where the system requires them
- separate hard mechanical effects from purely narrative emphasis

Why it matters:

- some outcomes are mechanically special, some are style only

### Creative Spell Or Ability Use

Target behavior:

- allow a GM to interpret abilities flexibly without corrupting hard state
- preserve the distinction between “legal mechanical effect” and “reasonable narrative extension”

Why it matters:

- a strong DM says “yes, within bounds,” not only “that is not in the description”

## DM Judgment Policies The Platform Should Support

These are not only rules. They are table-operation behaviors.

### When To Require A Roll

Target behavior:

- rolls should happen only when outcome is uncertain and the result matters
- certain actions should resolve automatically when success is obvious

Platform implication:

- the GM runtime needs explicit support for:
  - rolled resolution
  - passive resolution
  - auto-success
  - no-roll narration

### Setting And Hiding DCs

Target behavior:

- DCs may be hidden from players
- the GM may choose exact DCs within policy/module constraints

Platform implication:

- DC assignment should become a first-class behind-the-screen event

### Fail Forward

Target behavior:

- failed rolls should not always mean “nothing happens”
- allowed outcomes may include:
  - success with cost
  - partial information
  - new complication

Platform implication:

- consequence categories should be modeled, not left purely implicit

### Granting Advantage From Fiction

Target behavior:

- prior preparation, smart play, or relationship investment can improve odds

Platform implication:

- the runtime should be able to preserve structured reasons for advantage/disadvantage grants

### Rewarding Smart Play

Target behavior:

- the GM may grant inspiration-like resources or equivalent temporary benefits

Platform implication:

- the resource/effect engine should be able to represent such rewards

### Withholding And Revealing Information

Target behavior:

- the GM may conceal DCs, stats, and hidden facts
- the GM should still surface what the character would reasonably know

Platform implication:

- information visibility needs both player-facing and owner-audit forms

### Using Skills Without Rolling

Target behavior:

- proficiency and competence should sometimes produce direct narration instead of another roll

Platform implication:

- passive and no-roll criteria need structured support

### Pacing And Time Compression

Target behavior:

- the GM may compress calm time and expand dramatic time

Platform implication:

- time handling must support scene-level and turn-level granularity

### Safety Valves And Retreat

Target behavior:

- retreat and caution should be valid play, not punished by default

Platform implication:

- policy and consequence systems should support dignified off-ramps

### Narrative Rewards Becoming Mechanical Context

Target behavior:

- moments with no immediate numeric reward may later justify mechanical benefits

Platform implication:

- relationship state and narrative consequence state should be able to influence later resolution

### Player Agency

Target behavior:

- the GM owns world response, not player intention
- the platform must not collapse into the model dictating character thoughts or choices

Platform implication:

- prompts and runtime policy must preserve player agency as a hard boundary

## DM Authority Boundaries

Good target split:

### The GM may control

- the world
- NPC motives and reactions
- consequence framing
- hidden information
- pacing and scene transitions

### The GM may not control

- the player character's chosen actions
- the player character's thoughts, emotions, or speech
- hidden durable state changes without tool support

## Interaction Style Reference

The target DM style from the reference conversation can be summarized as:

- high-investigation
- low-combat by default
- high narrative reward
- patient and descriptive
- honest about rules vs judgment calls
- generous with useful information
- no gotcha energy

This should be treated as one supported play style, not the only possible one.

## What This Means For Platform Planning

Before authoring a serious 5e system module, the platform should support:

- richer character sheets
- structured resolution primitives
- advantage/passive/no-roll paths
- resource/effect/recovery handling
- combat and time modeling
- richer table-style policy
- more expressive audit events
- structured narrative-to-mechanical consequence links

Those gaps are tracked in:

- `docs/history/platform-readiness-epics.md`

## How To Use This Document

Use this as a benchmark when asking:

- “Can the platform support a DM behaving like this?”
- “Is this a system-module problem or a platform problem?”
- “What still needs to exist before building a 5e module?”

If the answer depends on structured mechanics, not just narration, the work likely belongs in the platform-readiness epics before the 5e module itself.
