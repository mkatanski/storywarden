# Codex DM Combat, Initiative, And Time Model Design

Date: 2026-04-19
Status: Draft approved in conversation, written for review

## 1. Summary

This spec defines `Epic 5: Combat, Initiative, And Time Model`.

The goal is to add a generic platform layer for:

- combatant roster and combat state
- initiative order
- round and turn lifecycle
- action-slot accounting
- elapsed time progression
- travel pace hooks
- rest timing hooks
- authoritative progression seams into Epic 4 expiry and recovery evaluation

The approved direction is:

- use a dedicated progression ledger as the authoritative mechanical timeline for cadence and time
- keep materialized cadence read models for fast current-state reads
- keep `event_log` as the audit and explanation layer rather than the canonical mechanics ledger
- keep `SceneState` focused on narrative framing rather than mechanical cadence
- keep narrative turns, progression records, and combat turns as separate concepts
- make Epic 5 the only authoritative producer of progression context for Epic 4
- keep the platform system-agnostic and avoid leaking D&D assumptions into core contracts

This is platform work. It does not implement the first D&D module, Epic 7 narrative consequence state, or Epic 9 full module authoring support beyond defining clean module-facing seams.

## 2. Context And Current Gaps

As of `main@1bfdd5f`, the platform already has:

- Epic 1 character runtime and module-owned sheet model
- Epic 2 resolution engine
- Epic 3 advantage, passive, and auto-resolution semantics
- Epic 4 resource, effect, and recovery engine
- table policy lifecycle and owner-facing audit plumbing

The remaining Epic 5 gap is narrower and more structural:

- `SceneState` only holds narrative scene framing plus a shallow `round` field
- the GM context packet has no dedicated cadence or combat section
- there is no durable encounter or combatant model
- there is no initiative order model
- there is no authoritative in-fiction turn lifecycle model
- there is no action-slot accounting model
- there is no durable elapsed-time or travel-pace progression layer
- there is no rest lifecycle model
- Epic 4 can evaluate expiry and recovery only when given explicit progression context, but no subsystem owns that progression context yet

The key architectural risk is overloading existing surfaces:

- expanding `SceneState` into a mechanical state bucket
- treating `event_log` as the source of truth for cadence mechanics
- reusing narrative chat turns as combat turns

Epic 5 should avoid all three.

## 3. Goals

### Primary goals

- Add a deterministic, durable, system-agnostic cadence layer.
- Support combatant roster, initiative ordering, and in-fiction turn sequencing without tying the core to D&D.
- Support event-driven time progression rather than a continuous global world clock.
- Provide explicit travel and rest lifecycle hooks.
- Make all structured cadence mutations auditable and attributable to the narrative turn that produced them.
- Keep the write model compatible with Epic 4 expiry and recovery services.
- Define a clean module-facing seam that Epic 9 can author against later.

### Non-goals

- Implementing D&D combat rules, action economy, travel rules, or rest rules in core
- Building a continuous always-on world clock
- Replacing the existing event log with a fully event-sourced application architecture
- Folding combat, travel, or rest state into `SceneState`
- Designing Epic 7 relationship and narrative consequence state
- Designing the full Epic 9 module-authoring UX

## 4. Core Decisions

### 4.1 Event-driven progression, not a continuous clock

Epic 5 should use event-driven progression only.

Time advances when the GM commits progression through deterministic tools and services. The platform should not assume an always-running canonical clock that increments outside committed play events.

This matches tabletop play more closely, stays more system-agnostic, and keeps progression auditable.

### 4.2 The progression ledger is the canonical mechanics timeline

Cadence and time changes should be stored as dedicated progression records in their own ledger.

That ledger is the source of truth for:

- encounter lifecycle
- initiative lifecycle
- combat turn lifecycle
- action-slot lifecycle
- elapsed unit totals
- discrete counter advancement
- travel pace changes
- rest lifecycle changes

### 4.3 Materialized cadence state is a derived read model

Epic 5 should project progression records into small current-state tables for fast reads.

Those read models are authoritative for runtime reads but not for historical truth. They must be fully derivable from the progression ledger and safe to rebuild.

### 4.4 `event_log` mirrors progression for audit, but is not the ledger

Epic 5 should continue appending structured audit events to `event_log`, linked to narrative `turnId` and `policyVersionId`.

However:

- the progression ledger remains the canonical mechanics timeline
- cadence read models derive from the progression ledger
- `/audit` and `/explain-turn` read mirrored audit data rather than reconstructing mechanics from the ledger

### 4.5 `SceneState` stays narrative

`SceneState` should continue to represent narrative framing only:

- location
- title
- summary
- active NPC ids
- open threads

It should not become the storage surface for:

- encounter roster
- initiative order
- active combat turn
- action-slot state
- elapsed time totals
- travel pace
- active rest state

### 4.6 Narrative turns, progression records, and combat turns are distinct

Epic 5 should preserve a hard split between:

- narrative turns: player input and GM response pairs
- progression records: committed cadence facts
- combat turns: projected in-fiction turn ownership inside an encounter

No existing table should be reused to represent all three.

### 4.7 Epic 5 produces progression contexts for Epic 4

Epic 4 already owns:

- effect expiry evaluation
- effect expiry commits
- recovery validation
- recovery application

Epic 5 should become the only authoritative producer of the contexts Epic 4 consumes:

- `elapsed_time`
- `step_advanced`
- `recovery_completed`

Epic 5 does not duplicate Epic 4 duration or recovery rules.

### 4.8 Primary encounter counter contract

Epic 5 should treat the first declared entry in `cadence.definitions.counters` as the
explicit primary encounter counter for read models.

- `counters[0]` is surfaced as `cadence.activeEncounter.primaryCounter`
- subsequent counters remain available in the general `cadence.counters` list
- modules that want a non-`round` encounter cadence define that counter first

## 5. Write Model

### 5.1 Dedicated progression ledger

Epic 5 should introduce a dedicated progression ledger table for cadence mechanics.

Recommended shape:

```ts
type ProgressionRecord = {
  id: string;
  sessionId: string;
  sequence: number;
  scopeType: 'session' | 'encounter' | 'combatant' | 'character';
  scopeId: string;
  kind:
    | 'combat_started'
    | 'combat_ended'
    | 'combatant_added'
    | 'combatant_removed'
    | 'initiative_order_set'
    | 'round_advanced'
    | 'turn_started'
    | 'turn_ended'
    | 'action_slot_opened'
    | 'action_slot_consumed'
    | 'time_advanced'
    | 'travel_pace_set'
    | 'rest_started'
    | 'rest_completed'
    | 'rest_interrupted';
  payloadJson: string;
  originTurnId: string;
  originPolicyVersionId: number;
  createdAt: string;
};
```

Required rules:

- `sequence` is strictly increasing within a session
- `scopeType` and `scopeId` keep the write model generic rather than encounter-only
- payloads are validated by service code per `kind`
- raw ledger writes are not exposed directly to the GM runtime

### 5.2 Generic progression kinds, not D&D commands

The ledger should store generic cadence facts only.

Core should not hardcode:

- `action`
- `bonus_action`
- `reaction`
- `short_rest`
- `long_rest`
- `fast_travel`
- `slow_travel`

Those become future module data such as slot keys, rest kinds, pace ids, or recovery ids. Epic 5 stores only the generic platform events and the module-owned ids carried in their payloads.

### 5.3 Ordered progression batches

The write service should support atomic progression batches as well as single progression writes.

This matters for transitions such as combat start, which often require an ordered bundle:

- `combat_started`
- `combatant_added` x N
- `initiative_order_set`
- `round_advanced`
- `turn_started`

Those records should commit in one transaction with one narrative origin.

### 5.4 No raw append API

The deterministic tool surface should expose intention-level operations rather than a raw `append_progression_record` tool.

That keeps invariants enforceable and prevents the GM runtime from bypassing legal transition rules.

## 6. Materialized Read Model

### 6.1 Generic progression projections

Epic 5 should materialize two generic projections that bridge directly into Epic 4:

#### `progression_elapsed_state`

Recommended shape:

```ts
type ProgressionElapsedState = {
  scopeType: 'session' | 'encounter' | 'combatant' | 'character';
  scopeId: string;
  unit: string;
  totalAmount: number;
};
```

This stores accumulated committed elapsed units such as:

- minutes
- hours
- watches

The core stores arbitrary unit keys as strings.

#### `progression_counter_state`

Recommended shape:

```ts
type ProgressionCounterState = {
  scopeType: 'session' | 'encounter' | 'combatant' | 'character';
  scopeId: string;
  counterKey: string;
  value: number;
};
```

This stores accumulated committed counter advancement such as:

- round
- scene
- watch

Again, the core stores arbitrary counter keys as strings.

These two projections are the generic bridge to Epic 4:

- `elapsed_time` effect durations consume elapsed-unit progression
- `step_count` effect durations consume counter progression

### 6.2 Session-level cadence view

Epic 5 should maintain a compact session cadence view rather than broadening `SceneState`.

Recommended shape:

```ts
type SessionCadenceState = {
  sessionId: string;
  activeEncounterId: string | null;
  activeTravelStateId: string | null;
  activeRestStateId: string | null;
  lastProgressionSequence: number;
};
```

This provides fast access to the active cadence pointers for the session.

### 6.3 Encounter and combatant views

Epic 5 should maintain dedicated encounter projections.

Recommended shape:

```ts
type EncounterState = {
  encounterId: string;
  sessionId: string;
  status: 'active' | 'ended';
  activeCombatantId: string | null;
  activeTurnNumber: number;
  initiativeOrderVersion: number | null;
};

type EncounterCombatantState = {
  combatantId: string;
  encounterId: string;
  characterId: string | null;
  displayName: string;
  sideKey: string | null;
  participationStatus: 'active' | 'removed' | 'defeated';
  initiativeRank: number | null;
  initiativeScore: number | null;
  tieBreaker: number | null;
};
```

Important rules:

- combatants may reference runtime characters, but must also support non-character participants
- ordering is generic initiative/order state, not a D&D subsystem baked into core
- encounter status is projected from progression events rather than updated independently

### 6.4 Action-slot view

Epic 5 should project current action-slot state separately from combatant roster state.

Recommended shape:

```ts
type CombatantSlotState = {
  encounterId: string;
  combatantId: string;
  slotKey: string;
  state: 'open' | 'consumed' | 'unavailable';
};
```

Slot keys remain generic strings declared later by the module contract. The core should not hardcode D&D names.

### 6.5 Travel and rest views

Epic 5 should project travel and rest cadence separately.

Recommended shape:

```ts
type TravelState = {
  travelStateId: string;
  sessionId: string;
  paceId: string;
  status: 'active' | 'ended';
  metadataJson: string;
};

type RestState = {
  restStateId: string;
  sessionId: string;
  restKindId: string;
  status: 'in_progress' | 'completed' | 'interrupted';
  metadataJson: string;
};
```

These projections hold the currently relevant cadence state without embedding system-specific meaning into core tables.

## 7. Narrative Turns, Progression Records, And Combat Turns

### 7.1 Narrative turn model remains unchanged

The existing `turns` table remains the narrative runtime unit:

- one player input
- one GM response
- one policy version anchor
- one `/explain-turn` anchor

Epic 5 should not repurpose this table to model in-fiction combat turns.

### 7.2 Progression records are the in-fiction mechanics timeline

A progression record is one committed cadence fact attributed back to one narrative turn.

A single narrative turn may emit:

- zero progression records
- one progression record
- many progression records

Example:

- `travel_pace_set`
- `time_advanced`
- `rest_started`

may all be committed inside one GM reply.

### 7.3 Combat turns are projected state, not narrative turns

Combat turn state answers:

- whose turn is active
- which turn number is active
- which slots are currently open
- whether the round has advanced

That state is projected from progression events such as:

- `turn_started`
- `turn_ended`
- `round_advanced`
- `action_slot_opened`
- `action_slot_consumed`

It is not the same thing as a chat turn.

### 7.4 Required origin linkage

Every progression record should capture:

- `originTurnId`
- `originPolicyVersionId`

This gives Epic 5 a clean audit seam:

- the progression ledger stays canonical
- owner-facing audit can still attribute cadence changes to the exact narrative turn and policy version that produced them

## 8. Progression Service And Transaction Discipline

Epic 5 should center on a dedicated progression service that owns:

- transition validation
- canonical progression-record append
- read-model projection updates
- derivation of Epic 4 progression contexts
- synchronized audit-event append

Recommended transaction order:

1. validate the requested progression command or batch against current cadence read models
2. append canonical progression records
3. update materialized cadence read models
4. derive Epic 4 progression contexts from the committed progression records
5. run Epic 4 expiry evaluation for affected scopes
6. commit any resulting `expireEffects` operations
7. apply any explicitly triggered recoveries
8. append synchronized `event_log` audit entries
9. commit the outer transaction

If any step fails, the full progression batch and all derived Epic 4 side effects must roll back together.

## 9. Epic 4 Integration Seam

### 9.1 Producer and consumer split

Epic 5 owns:

- progression validation
- progression record commit
- cadence projection updates
- derivation of progression contexts

Epic 4 owns:

- effect expiry evaluation
- effect expiry commits
- recovery validation
- recovery application

Epic 5 should never duplicate Epic 4 duration or recovery rules.

### 9.2 Contexts Epic 5 produces

Every committed progression batch may produce zero or more Epic 4 contexts.

#### Elapsed advancement

`time_advanced(unit, amount)` produces:

- `elapsed_time(unit, amount)`

#### Discrete counter advancement

`round_advanced` and similar counter-style progression produce:

- `step_advanced(counter, amount)`

#### Recovery completion

`rest_completed` may produce:

- one or more `recovery_completed(recoveryId)` contexts

and may also trigger:

- explicit `applyRecovery(recoveryId, elapsed, interrupted)` calls

when the rest-kind configuration maps completion to module-defined recovery ids.

### 9.3 No inference from narrative text or scene state

Expiry and recovery should never be inferred from:

- `SceneState`
- recap text
- GM prose
- narrative turn counts

The only authoritative path is:

committed progression record -> derived Epic 4 context -> Epic 4 service call

## 10. GM Context Packet

Epic 5 should add a new `cadence` section to the GM context packet rather than broadening `scene`.

Recommended shape:

The `primaryCounter` field is derived from `cadence.definitions.counters[0]`.

```ts
type CadencePacket = {
  activeEncounter: null | {
    encounterId: string;
    activeCombatantId: string | null;
    activeTurnNumber: number;
    primaryCounter:
      | {
          counterKey: string;
          value: number | null;
        }
      | null;
    combatants: Array<{
      combatantId: string;
      displayName: string;
      sideKey?: string;
      initiativeRank?: number;
      initiativeScore?: number;
      participationStatus: string;
    }>;
    activeCombatantSlots: Array<{
      slotKey: string;
      state: 'open' | 'consumed' | 'unavailable';
    }>;
  };
  activeTravel: null | {
    paceId: string;
  };
  activeRest: null | {
    restKindId: string;
    status: 'in_progress' | 'completed' | 'interrupted';
  };
  elapsed: Array<{
    scopeType: string;
    scopeId: string;
    unit: string;
    totalAmount: number;
  }>;
  counters: Array<{
    scopeType: string;
    scopeId: string;
    counterKey: string;
    value: number;
  }>;
};
```

Design rules:

- `scene` remains narrative framing
- `cadence` carries projected mechanics pacing state
- the packet should stay compact and GM-usable rather than dumping raw ledger history

## 11. Module-Facing Seams

Epic 5 should add an optional module-owned cadence contract later consumed by Epic 9 authoring work.

Minimal surface:

- `initiative`
  - optional profile or ordering configuration
  - tie policy metadata
- `counters`
  - module-declared counter keys such as `round` or `scene`
- `actionSlots`
  - module-declared slot keys and refresh semantics
- `travelPaces`
  - module-declared `paceId` values
- `restKinds`
  - module-declared rest lifecycle ids and mapped recovery ids

Important rules:

- these definitions remain optional and module-owned
- the core stores and enforces only generic ids and transition rules
- the core never hardcodes slot keys, pace ids, rest ids, or counter keys

This is the only Epic 9 seam defined here. Full authoring ergonomics remain out of scope for Epic 5.

## 12. Deterministic Tool Surface

Internally Epic 5 should use one progression service, but the GM-facing tool layer should remain narrow and intention-level.

Recommended tool families:

- `get_cadence_state`
- `start_combat`
- `end_combat`
- `add_combatant`
- `remove_combatant`
- `set_initiative_order`
- `advance_round`
- `start_combat_turn`
- `end_combat_turn`
- `consume_action_slot`
- `advance_time`
- `set_travel_pace`
- `start_rest`
- `complete_rest`
- `interrupt_rest`

Those tools should map to validated progression batches underneath rather than exposing a raw ledger append surface.

## 13. Core Invariants

- The progression ledger is the canonical mechanics timeline for cadence and time.
- Materialized cadence state is fully derivable from the ledger and may be rebuilt.
- `event_log` is not the canonical cadence ledger.
- `SceneState` remains narrative framing only.
- Narrative turns, progression records, and combat turns remain separate concepts.
- Progression commits and derived Epic 4 side effects are atomic.
- Core never hardcodes D&D-specific slot keys, pace ids, rest ids, or counter keys.
- Combatants may represent runtime characters or non-character participants.
- Initiative is modeled as generic ordering state.
- Invalid module cadence definitions fail at module-load time rather than during live mutation.

## 14. Testing Strategy

Epic 5 should add coverage at four levels.

### Repository and projector tests

- progression append ordering
- session-local sequence monotonicity
- read-model rebuild correctness
- scope isolation across sessions and encounters

### Service tests

- legal and illegal transition validation
- atomic progression batches
- combatant lifecycle validation
- slot refresh and consumption behavior
- generic id handling without D&D assumptions

### Epic 4 integration tests

- `round_advanced` produces `step_advanced`
- `time_advanced` produces `elapsed_time`
- `rest_completed` triggers `recovery_completed`
- configured rest completion invokes `applyRecovery`
- rollback if expiry or recovery side effects fail

### Live session and MCP tests

- cadence packet appears separately from `scene`
- one narrative turn can emit multiple progression records
- mirrored audit events link progression back to the origin narrative turn
- current cadence state stays scoped to the active session and module coordinates

## 15. Out Of Scope And Clean Seams

Epic 5 intentionally stops before:

- D&D-specific action economy or travel semantics
- Epic 7 narrative consequence state
- Epic 9 full authoring helpers and validation UX

The clean seams left behind are:

- module-owned cadence definitions
- generic progression context emission into Epic 4
- cadence packet delivery to the GM runtime
- owner-facing audit linkage through mirrored `event_log` entries

That is the intended platform foundation for later D&D module authoring without leaking D&D assumptions into the core runtime contracts.
