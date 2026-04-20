# Codex DM Campaign Session Lifecycle And Onboarding Design

Date: 2026-04-20
Status: Draft approved in conversation, written for review

## 1. Summary

This spec defines a campaign/session UX pass for the terminal REPL.

The approved direction is:

- stop silently booting one implicit `default-campaign` and `default-session`
- introduce a shell-level campaign/session attachment model
- make `/systems` the global command for installed system modules
- make `/campaign` a help-and-lifecycle command with explicit subcommands
- keep `campaign` and `session` distinct:
  - one campaign is the long-running game
  - many sessions may exist over time inside one campaign
  - at most one session may be `open` for a campaign at once
- make `/campaign create` a guided onboarding flow
- block play start until the campaign has at least one playable character
- make `/campaign resume <campaign-id>` reconnect to the latest open session or create a new session if none is open
- make the GM speak first after session resume or new-session creation
- keep session-opening and session-wrap-up behavior system-guided through prompt fragments and module-scoped rules, not hardcoded D&D logic
- keep session close lifecycle runtime-owned even if GM wrap-up generation fails
- preserve deterministic mechanics and auditable tool use for any durable state changes
- move the existing campaign-seed studio flow to `/campaign draft <theme>`

This is a platform UX and runtime-lifecycle spec. It does not implement a finished D&D game, a universal rewards engine, or plugin/hybrid module execution.

## 2. Goals

### Primary goals

- Make the campaign/session model legible to the operator.
- Make system selection visible and explicit before campaign creation.
- Prevent playable campaign start without at least one playable character.
- Let users list campaigns and reconnect intentionally instead of relying on one hidden default.
- Preserve the invariant that one campaign pins one exact `systemModuleId@version`.
- Make the GM start resumed and newly opened sessions without waiting for the player to type first.
- Let the active system guide session opening and session wrap-up without teaching the runtime D&D-specific rules.
- Keep durable state changes inside deterministic tools and persisted tables.

### Non-goals

- Designing a full TUI or graphical setup wizard
- Adding separate first-class `/session ...` commands in this pass
- Inventing a generic XP, loot, or inventory engine for all future systems
- Adding executable plugin or hybrid module hooks
- Redesigning prompt-assisted character creation itself
- Building cloud sync, multi-user play, or remote matchmaking

## 3. Scope And Boundaries

### In scope

- REPL startup and shell-state changes
- `/systems` and `/campaign` command-surface redesign
- guided campaign creation and first-character onboarding
- persistent session lifecycle state
- reconnect semantics
- GM-first session opening and resume briefing
- GM-guided session wrap-up plus runtime-owned session close
- documentation and regression-test impact for the above

### Out of scope

- new combat/time mechanics
- new character-sheet schema features
- new cross-system reward primitives beyond what the runtime already supports
- speculative module action DSLs
- plugin/hybrid module execution

### Architectural boundary

System-specific behavior stays in system modules and prompt/rules assets.

The core runtime may know:

- how to list modules
- how to pin campaigns to exact module coordinates
- how to open, resume, and close sessions
- how to run GM lifecycle prompts
- how to expose deterministic tools

The core runtime must not know:

- when D&D awards XP
- how treasure parcels work for a specific game
- which wrap-up steps a given system prefers

## 4. Core Decisions

### 4.1 The REPL starts unattached

The application should no longer auto-create and auto-attach to one implicit live session at process start.

Instead, the REPL starts in a shell state with:

- no active campaign
- no active session
- a short prompt/help message directing the operator to:
  - `/systems`
  - `/campaign list`
  - `/campaign create`
  - `/campaign resume <campaign-id>`

This removes the current hidden-default behavior that makes the app feel like it is already inside a campaign without the operator understanding which one.

### 4.2 Campaign and session remain distinct

A campaign is the durable long-running game container. It owns:

- campaign name
- play mode
- pinned `systemModuleId`
- pinned `systemModuleVersion`
- locale
- active policy version
- campaign-bound characters

A session is one play meeting or play-night instance inside a campaign. It owns:

- session title
- recap
- scene state
- turn history
- event history
- open/closed lifecycle state

### 4.3 One open session per campaign

Each campaign may have many historical sessions over time, but at most one may be `open`.

This matches tabletop reality:

- reconnect during the same interrupted play meeting should return to the same session
- starting the next real play meeting should create a new session inside the same campaign

### 4.4 No play start without a playable character

Campaign creation may persist the campaign record before session start, but play cannot start until the campaign has at least one playable character scoped to the pinned module coordinates.

If a campaign has zero playable characters:

- `/campaign create` must continue into onboarding instead of opening play
- `/campaign resume <campaign-id>` must route into the same onboarding flow instead of opening or creating a playable session

### 4.5 `/campaign` is a help-first lifecycle command

Running `/campaign` with no subcommand must list available subcommands and show the current shell attachment state. It must not silently perform one side effect.

### 4.6 GM-first session opening is a lifecycle run, not a player turn

The initial GM message after resume or new-session creation should not be modeled as a normal player-triggered turn.

It is a session lifecycle run:

- no player input created it
- it should not become a normal narrated turn sequence
- it should not distort `/explain-turn`
- it may still be logged as a session lifecycle event for traceability

### 4.7 Session close is runtime-owned, guidance is system-owned

Ending a session should work even if the GM lifecycle prompt fails or is absent.

The runtime owns:

- whether the session becomes `closed`
- when that durable transition is recorded
- the shell-state transition after closure

The active system owns:

- how the GM should think about wrap-up
- what rules or rewards matter
- what the GM should review before closing the session

## 5. User-Facing Command Surface

### 5.1 `/systems`

`/systems` lists installed system modules discovered from `systems/<id>/<version>/`.

Recommended output fields:

- display name
- `id@version`
- default locale
- supported locales

This is a global command and should not depend on an active campaign.

### 5.2 `/campaign`

`/campaign` shows:

- available subcommands
- whether a campaign is currently selected
- whether a session is currently attached and open
- the pinned system/version when a campaign is selected

Approved subcommands in this pass:

- `/campaign list`
- `/campaign create`
- `/campaign resume <campaign-id>`
- `/campaign end-session`
- `/campaign status`
- `/campaign draft <theme>`

### 5.3 `/campaign list`

`/campaign list` shows all campaigns with enough context to reconnect intentionally.

Recommended fields:

- campaign id
- campaign name
- pinned system/version
- play mode
- party count
- latest session title or sequence
- latest session status: `open` or `closed`

This satisfies the need to list active campaigns/sessions without introducing a separate `/session` command yet.

### 5.4 `/campaign create`

`/campaign create` runs a guided, multi-step onboarding flow in the REPL.

Recommended wizard steps:

1. choose installed system module
2. choose campaign name
3. choose play mode, defaulting to the current runtime default if the operator accepts the default
4. create or import the first playable character
5. create the first session
6. emit the GM-first opening message

The first version should stay narrow:

- it may reuse existing character creation/import services internally
- it does not need a fully generic form engine
- it should keep state in an explicit onboarding flow object rather than pretending the operator is already in normal play

### 5.5 `/campaign resume <campaign-id>`

`/campaign resume <campaign-id>` should:

1. load the campaign
2. validate the pinned module and policy files normally
3. check for at least one playable character
4. if no playable character exists, route into onboarding instead of opening play
5. if an open session exists, attach to it
6. otherwise create a new session and mark it `open`
7. emit the GM-first opening/resume message

### 5.6 `/campaign end-session`

`/campaign end-session` should:

- require an active attached session
- invoke the GM wrap-up lifecycle run
- allow deterministic tools during wrap-up
- record lifecycle results
- mark the session `closed`
- detach the shell from the now-closed session

After successful closure, the shell may remain attached to the campaign but not to a session.

### 5.7 `/campaign status`

`/campaign status` shows current shell state:

- selected campaign or none
- active session or none
- session lifecycle status
- pinned system/version
- party summary

### 5.8 `/campaign draft <theme>`

The current studio seed-generation feature remains available, but only under an explicit subcommand.

This preserves existing functionality without overloading `/campaign` itself.

If no campaign is selected, `/campaign draft <theme>` should return guidance rather than silently drafting into a hidden default campaign.

## 6. Shell State Model

The REPL should move from a single boot-time live session object to a shell/application state with three operator-visible modes:

- `shell_idle`
  - no active campaign
  - no active session
- `campaign_setup`
  - active campaign selected
  - no active session yet
  - onboarding flow in progress or required
- `session_play`
  - active campaign selected
  - active session attached and open

This shell-level state is process-local. It does not replace durable campaign or session persistence.

## 7. Session Persistence Model

### 7.1 New lifecycle fields

Sessions should gain durable lifecycle state.

Minimum additions:

- `status`: `open | closed`
- `closed_at` timestamp, nullable

Recommended additions:

- `sequence` per campaign for operator-friendly titles such as `Session 3`

### 7.2 Repository capabilities

The campaign repository should gain a `list` capability suitable for `/campaign list`.

The session repository should gain capabilities for:

- list by campaign
- list recent sessions
- get latest open session for one campaign
- create open session
- close session

### 7.3 Database enforcement

The one-open-session-per-campaign invariant should be enforced by persistence, not only by application code.

Use a partial unique index or equivalent SQLite-safe constraint to prevent two open sessions from existing for the same campaign.

### 7.4 Lifecycle events

Session lifecycle should be durable in the event log with dedicated event kinds instead of reusing normal player-turn events.

Recommended event families:

- `session_opened`
- `session_resumed`
- `session_briefing_generated`
- `session_wrap_up_started`
- `session_wrap_up_completed`
- `session_wrap_up_failed`
- `session_closed`

These events should remain session-scoped but need not carry turn ids.

## 8. GM-First Session Opening

### 8.1 Opening kinds

There are two GM-first opening cases:

- `resume briefing`
  - used when reconnecting to an already-open session
- `new session opening`
  - used when the runtime creates a fresh session for the selected campaign

### 8.2 Opening context

The GM lifecycle run for opening should include enough context to orient the operator without mutating mechanics by default:

- campaign identity
- pinned system/version
- party summary
- previous recap if any
- current scene state
- open threads
- recent dialogue if resuming an open session
- cadence state
- narrative context

### 8.3 Prompting model

The opening run should use:

- the normal prompt-bundle resolution rules
- an optional system prompt fragment such as `session_opening`
- a narrow platform-owned fallback instruction if that fragment is missing

This keeps the system in control of tone and preferred opening structure without requiring a new manifest contract.

### 8.4 Persistence behavior

The opening message should be shown immediately after `/campaign resume <campaign-id>` finishes.

It should be logged as lifecycle output, not as:

- `player_input`
- `gm_response`
- a normal turn in `turns`

## 9. Character Onboarding Rule

This spec does not require generic `/character` subcommands to work in a session-less shell.

Instead:

- initial mandatory character onboarding is owned by `/campaign create`
- legacy campaigns with zero playable characters use the same onboarding flow on `/campaign resume`
- existing `/character ...` commands may remain play-session-oriented in this pass

This keeps the first implementation smaller and avoids forcing all current character-event behavior to operate without a session id.

## 10. GM-Guided Session Wrap-Up

### 10.1 Guidance model

The active system should guide wrap-up through prompt fragments and module-scoped rules, not through a new declarative action DSL.

Approved direction:

- add optional prompt support for a fragment such as `session_wrap_up`
- optionally pair it with `session_opening`
- continue to rely on normal active-module rules lookup for concrete system guidance

### 10.2 Runtime role

The runtime should:

- build a wrap-up lifecycle context
- invoke the GM with that context
- keep deterministic tools available
- allow wrap-up tool events to remain session-scoped without requiring a normal turn id
- record wrap-up success or failure
- close the session durably

### 10.3 GM role

The GM should:

- review recap, scene, party, cadence, and narrative state
- follow system guidance about what matters at session end
- decide whether to grant rewards, apply recovery, record consequences, update threads, or do nothing
- use deterministic tools for any durable state changes

### 10.4 System role

The system should:

- tell the GM how session end is supposed to work in that ruleset
- point the GM toward relevant reward, downtime, or closure logic
- remain fully scoped to the active module pack

The system does not get executable wrap-up hooks in this phase.

### 10.5 No universal reward promise

This feature must not pretend the platform already has universal XP, loot, or inventory semantics for every future system.

Wrap-up in this pass may only use:

- the deterministic tools the runtime already provides
- any future deterministic reward tools added explicitly in separate work

If a system wants richer reward handling later, that should be built as explicit runtime primitives rather than smuggled in through prompt prose.

## 11. Session-End Failure Semantics

Session closure must remain possible even if GM wrap-up generation fails.

Approved behavior:

- the runtime attempts the GM wrap-up lifecycle run
- if it succeeds, the output and any tool-driven state changes are recorded
- if it fails, the failure is recorded as a lifecycle event
- the runtime still retains authority to mark the session `closed`

This matches the approved requirement that runtime can own session state independently of GM output.

## 12. Data And Code Impact

This design implies a shift from one boot-time `createLiveSession(...)` model to a shell/controller layer that can:

- start unattached
- attach to different campaigns over time
- attach or detach from sessions
- run onboarding flows
- bootstrap lifecycle GM runs

Likely impact areas:

- `src/app/bootstrap.ts`
- `src/terminal/repl.ts`
- `src/terminal/commands.ts`
- `src/db/repositories/campaign-repository.ts`
- `src/db/repositories/session-repository.ts`
- session-scoped event and lifecycle helpers
- prompt resolution for optional lifecycle fragments

The existing deterministic tool bridge should remain session-aware and reusable for:

- normal turns
- GM-guided session wrap-up runs

## 13. Testing And Verification Impact

This work should extend or add coverage for:

- shell startup with no active campaign/session
- `/systems` discovery output
- `/campaign` help output
- campaign listing
- guided campaign creation
- blocking session start without a playable character
- resume-to-open-session behavior
- resume-creates-new-session behavior after close
- GM-first opening output for resume and new session
- session close success and wrap-up failure behavior
- open-session uniqueness guarantees

Relevant existing suites to inspect:

- `tests/app/live-session.test.ts`
- `tests/gm/codex-gm.test.ts`
- `tests/terminal/commands.test.ts`
- `tests/prompts/prompt-resolver.test.ts`
- `tests/modules/discovery.test.ts`
- repository tests covering session persistence

Docs likely needing refresh after implementation:

- `README.md`
- `docs/current-state.md`

## 14. Rollout Notes

The first implementation should optimize for clarity over completeness.

That means:

- no separate `/session` command surface yet
- no generic action DSL for wrap-up
- no universal reward engine promises
- no attempt to redesign every existing command in the same pass

The target user-facing result is simple:

- operators can see installed systems
- operators can see campaigns
- operators can create a campaign intentionally
- operators cannot start play without a character
- operators can resume and end sessions explicitly
- the GM starts first when a session opens or resumes
