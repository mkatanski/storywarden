# Epic 7 Narrative State Design

Date: 2026-04-19
Status: Approved in conversation, written for review

## 1. Summary

Epic 7 adds a generic platform layer for durable narrative state without turning core runtime contracts into D&D-specific mechanics or a freeform knowledge graph.

The approved direction is a focused `narrative-state` subsystem with:

- typed narrative refs from day one
- three distinct durable record types:
  - relationship state
  - narrative consequence
  - narrative thread
- semantic mutation tools instead of generic patch APIs
- explicit promotion into bounded GM runtime context
- mirrored audit events and turn explanations

This design reuses the existing Epic 1-6 and 8 patterns:

- deterministic tool-owned durable mutation
- SQLite as source of truth
- visibility-aware audit logging
- turn and policy version linkage
- bounded context packet assembly

It does not implement the first D&D module. It defines the platform seams that a future module can use.

## 2. Scope And Constraints

### Goals

- Persist narrative consequence state beyond one scene.
- Support generic relationship or affinity style state without hardcoding D&D concepts.
- Support narrative tags and threads that can later influence GM reasoning and, where appropriate, deterministic mechanics.
- Make promotion from narrative outcomes into runtime context explicit and inspectable.
- Keep hidden versus public narrative consequences durable and auditable.
- Integrate with existing policy, audit, resolution, cadence, and module contracts instead of duplicating them.

### Constraints

- Core contracts must stay system-agnostic.
- Durable state changes must remain deterministic and auditable.
- Narrative state must not become an unstructured dumping ground.
- Epic 7 must not introduce a generic graph engine.
- Epic 7 must not hardwire D&D nouns into core runtime code.
- Initial implementation should be narrow even though the contract is extensible.

### Explicit Non-Goals

- Implementing `systems/dnd...`
- Adding a general entity system
- Adding automatic narrative expiry or lifecycle automation beyond explicit terminal transitions
- Making the resolution engine consult narrative tables directly
- Auto-promoting all scene threads into durable narrative state

## 3. Current Gaps In The Codebase

The current platform already has strong deterministic and audit seams, but it does not yet have a first-class durable narrative state surface.

### What exists now

- Scene framing includes `openThreads` as raw strings in `SceneState`.
- The GM context packet already carries scene, cadence, party, recap, recent dialogue, engine policy, and policy summary.
- Runtime resources and effects use schema-backed repositories, semantic services, mirrored audit events, and visibility-aware state.
- Cadence uses progression records plus projected runtime state.
- Event log entries are visibility-aware and linked to turns and policy versions.
- `/audit` and `/explain-turn` already support durable behind-the-screen inspection.

### Exact Epic 7 gaps

- No typed durable reference model for narrative subjects or targets.
- No durable store for relationship state.
- No durable store for narrative consequences.
- No durable store for durable narrative threads beyond raw scene strings.
- No narrative-state packet section in `ContextPacket`.
- No semantic narrative-state mutation or query tools.
- No audit event kinds for narrative-state changes.
- No explicit explanation linkage from narrative state to later rulings.
- No module seam for declaring narrative kind vocabularies.

## 4. Doc Drift To Call Out Explicitly

The design work should account for current code, not only older docs.

- `docs/platform-readiness-epics.md` understates how much of Epic 8 already exists.
  The current codebase already has turn-bound explanation dossiers, durable visibility-aware event logging, `/audit`, `/explain-turn`, and mirrored runtime or cadence events linked back to the active turn and policy version.
- `docs/superpowers/specs/2026-04-18-codex-dm-system-modules-design.md` describes a broader future-facing module surface than the current runtime implements.
  The current shipped module contract supports:
  - character schema and creation
  - resources
  - effects
  - optional resolution profiles
  - optional cadence definitions
  - rules
  - prompts
  It does not yet implement the broader actions or templates surface described in that earlier design note.

Epic 7 should be designed against the current implemented seams, while leaving a clean future path.

## 5. Architectural Decision

### Recommended approach

Use dedicated narrative-state tables and services, with mirrored event-log and explanation integration.

Why this approach:

- It matches the existing resource, effect, and cadence patterns.
- It keeps current state queryable without replaying the entire event log.
- It reuses existing turn, visibility, and policy version plumbing.
- It gives the GM packet a focused durable narrative surface.

### Rejected alternatives

#### Event-log-only narrative state

Rejected because:

- current-state queries become fragile
- packet assembly becomes replay-heavy
- it encourages vague payloads in `event_log`
- it weakens inspectability

#### Full narrative event ledger plus projector

Rejected for the first cut because:

- it duplicates cadence-style machinery too early
- it adds complexity before Epic 7 needs it
- the immediate need is durable inspectable state, not a second historical projection engine

## 6. Core Contract

Epic 7 adds one new platform surface: `narrative state`.

It has three distinct durable record types.

### 6.1 Relationship State

Persistent directional relationship state between two typed refs.

Use cases:

- trust
- affinity
- debt
- rivalry
- respect

### 6.2 Narrative Consequence

Persistent world or social consequence created by play.

Use cases:

- an NPC owes the party a favor
- local guards are suspicious
- a shrine has been partially restored

### 6.3 Narrative Thread

Persistent ongoing thread or tag with explicit lifecycle state.

Use cases:

- unresolved debt
- promised return to a location
- an ongoing investigation lead

### Why the split is mandatory

- A relationship is not just a tag.
- A consequence is not just a thread.
- A thread is not just a relationship.

Collapsing them into one generic record type would immediately reduce inspection quality and encourage vague payloads.

## 7. Typed Narrative Refs

Epic 7 uses a typed ref envelope from day one.

```ts
type NarrativeRef =
  | { kind: 'character'; id: string }
  | { kind: 'npc'; id: string }
  | { kind: 'location'; id: string }
  | { kind: 'campaign'; id: string };
```

### Contract rule

The contract is generic and typed.

### Implementation rule

The first implementation only resolves a small approved set of ref kinds.

### v1 resolvable kinds

- `character`
- `npc`
- `location`
- `campaign`

### Resolution rules

- `character`
  Resolves through the existing scoped runtime character repository.
- `campaign`
  Resolves through the current campaign row.
- `npc`
  Resolves through a new campaign-local narrative ref catalog.
- `location`
  Resolves through a new campaign-local narrative ref catalog.

### Narrowness rule

Epic 7 stays narrow by controlling resolver kinds and validation rules, not by making `npc` or `location` scene-bound. Durable narrative state must remain durable beyond the current scene.

## 8. Persistence Model

Epic 7 adds four new core tables.

### 8.1 `campaign_narrative_refs`

Campaign-valid resolver catalog for non-character refs.

Purpose:

- durable registration of `npc` refs
- durable registration of `location` refs
- campaign-safe resolution for narrative-state records

Expected fields:

- `campaign_id`
- `ref_kind`
- `ref_id`
- `display_name`
- `status`
- `metadata_json`
- timestamps

This table is not a generic entity system. It is only a durable resolver surface for approved non-character ref kinds.

### 8.2 `relationship_states`

Current relationship edges.

Expected fields:

- `id`
- `campaign_id`
- `kind`
- `source_ref_kind`
- `source_ref_id`
- `target_ref_kind`
- `target_ref_id`
- `summary`
- `visibility`
- `promotion`
- `status`
- optional `strength_value`
- optional `rank_key`
- timestamps

### 8.3 `narrative_consequences`

Current or terminal durable consequences.

Expected fields:

- `id`
- `campaign_id`
- `kind`
- optional `subject_ref_kind`
- optional `subject_ref_id`
- optional `target_ref_kind`
- optional `target_ref_id`
- `scope`
- `summary`
- `detail_json`
- `visibility`
- `promotion`
- `status`
- timestamps

### 8.4 `narrative_threads`

Current or terminal durable threads.

Expected fields:

- `id`
- `campaign_id`
- `kind`
- `title`
- optional `subject_ref_kind`
- optional `subject_ref_id`
- optional `target_ref_kind`
- optional `target_ref_id`
- `summary`
- `visibility`
- `promotion`
- `status`
- timestamps

### Storage rule

Refs should be stored as explicit `kind` plus `id` columns, not as opaque JSON blobs. This keeps validation, filtering, and packet assembly readable.

### JSON rule

Only consequences should carry constrained `detail_json` in v1. Open-ended JSON on every table would push Epic 7 toward a dumping ground.

## 9. Record Contracts

### 9.1 Relationship State

```ts
type RelationshipState = {
  id: string;
  campaignId: string;
  kind: string;
  source: NarrativeRef;
  target: NarrativeRef;
  summary: string;
  visibility: Visibility;
  promotion: 'none' | 'gm_context' | 'mechanical_candidate';
  status: 'active' | 'retired' | 'superseded';
  strengthValue?: number;
  rankKey?: string;
};
```

### 9.2 Narrative Consequence

```ts
type NarrativeConsequence = {
  id: string;
  campaignId: string;
  kind: string;
  subject?: NarrativeRef;
  target?: NarrativeRef;
  scope: 'scene' | 'session' | 'campaign';
  summary: string;
  detailJson: Record<string, unknown>;
  visibility: Visibility;
  promotion: 'none' | 'gm_context' | 'mechanical_candidate';
  status: 'active' | 'resolved' | 'superseded' | 'retired';
};
```

### 9.3 Narrative Thread

```ts
type NarrativeThread = {
  id: string;
  campaignId: string;
  kind: string;
  title: string;
  subject?: NarrativeRef;
  target?: NarrativeRef;
  summary: string;
  visibility: Visibility;
  promotion: 'none' | 'gm_context' | 'mechanical_candidate';
  status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded';
};
```

## 10. Module Seam

Epic 7 adds an optional module seam:

```yaml
narrative:
  definitions: narrative/definitions.yaml
```

The module defines allowed narrative kinds, not concrete campaign entities.

### Kind categories

- `relationshipKinds`
- `consequenceKinds`
- `threadKinds`

### Role-aware definitions

Kind definitions are role-aware, not a single generic allowed-ref list.

Example:

```yaml
relationshipKinds:
  - id: trust
    sourceKinds: [character, npc]
    targetKinds: [character, npc]
    directional: true
    valueMode: integer
    defaultVisibility: public
    allowVisibilityOverride: false

consequenceKinds:
  - id: favor_owed
    subjectKinds: [character, campaign]
    targetKinds: [npc, campaign]
    scopes: [campaign]
    detailSchema: favor_owed
    defaultVisibility: owner_audit
    allowedVisibilityOverrides: [gm_hidden, reveal_later]

threadKinds:
  - id: unresolved_debt
    subjectKinds: [character, campaign]
    targetKinds: [npc, location, campaign]
    defaultVisibility: public
    allowVisibilityOverride: true
```

### Visibility override rules

Visibility policy belongs in the kind definition.

Rules:

- each kind may use exactly one override mechanism:
  - `allowVisibilityOverride: true|false`
  - or `allowedVisibilityOverrides: [...]`
- if neither is present, default is `false`
- if `allowVisibilityOverride: true`, any platform visibility value is allowed
- if `allowedVisibilityOverrides` is present, only that subset is allowed
- service validation must enforce this before commit

### Metadata limits

The first version should only allow a very small extra metadata vocabulary:

- `directional`
- `valueMode`
- `detailSchema`
- allowed scopes
- default visibility
- override visibility policy

No expression language. No scripted mechanics. No automatic effect application.

### Kind id policy

Use a hybrid rule:

- storage uses string kind ids in core tables
- if the module provides narrative definitions, writes must use module-declared kind ids
- the core may reserve a tiny `generic/*` namespace for smoke coverage and bootstrap packs only

This prevents arbitrary one-off strings from turning narrative state into junk memory.

## 11. Semantic Mutation Surface

Epic 7 should expose a small semantic write surface.

### 11.1 `register_narrative_ref`

Registers a campaign-valid `npc` or `location` ref, or refreshes the display name and metadata of a registered one. A retired ref stays retired: registering it again is an error.

Why explicit registration is required:

- durable `npc` and `location` refs must not appear implicitly
- turning a scene-local handle into campaign state must be auditable

### 11.2 `upsert_relationship_state`

Creates or updates one relationship edge. An update sets the summary and values; it may repeat the edge's visibility and promotion but not change them, and a `retired` or `superseded` edge is not updated.

> Note, 2026-11-29 (SW-106): a `retired` or `superseded` edge no longer blocks its kind and endpoints. The upsert creates a new edge, with its own id, next to the ended one, which the upsert leaves as it was for the audit; only one active edge per kind and endpoints exists. `docs/architecture/design.md` (7.7) holds the current rule.

### 11.3 `record_narrative_consequence`

Creates one durable consequence.

### 11.4 `advance_narrative_thread`

Creates or advances one durable thread. An advance may repeat the thread's kind, refs, visibility and promotion but not change them, and a thread in a terminal status is not advanced.

### 11.5 `promote_narrative_state`

Marks an existing state record as:

- `gm_context`
- or `mechanical_candidate`

Promotion is explicit and auditable. It must never be inferred from free text.

### 11.6 `resolve_narrative_state`

Applies an explicit terminal lifecycle transition.

Required shape:

```ts
type ResolveNarrativeStateInput = {
  stateType: 'relationship' | 'consequence' | 'thread';
  stateId: string;
  terminalStatus: 'resolved' | 'superseded' | 'retired' | 'closed';
  reasonCode: string;
  replacementStateId?: string;
};
```

Rules:

- terminal transitions are validated per record category
- a record already in a terminal status is not resolved again
- `superseded` may require `replacementStateId`; a record cannot name itself as its replacement
- the transition must mirror both previous and next status in audit payloads

Expected valid terminal transitions:

- relationships:
  - `retired`
  - `superseded`
- consequences:
  - `resolved`
  - `superseded`
  - `retired`
- threads:
  - `resolved`
  - `closed`
  - `superseded`

### 11.7 `list_narrative_state`

Returns relevant current narrative state for packet assembly, runtime inspection, and future module-owned helpers.

### Validation rules for all writes

- all refs must resolve before commit
- `npc` and `location` refs must already exist in `campaign_narrative_refs`
- kind ids must be valid for the active module when Epic 7 module definitions exist
- visibility must satisfy the kind definition rules
- generic arbitrary patch operations are not supported in v1

## 12. Context Packet Integration

Epic 7 adds a bounded `narrative` section to the GM packet.

```ts
type NarrativeContextPacket = {
  relationships: RelationshipState[];
  consequences: NarrativeConsequence[];
  threads: NarrativeThread[];
  promotedContext: Array<{
    stateId: string;
    stateType: 'relationship' | 'consequence' | 'thread';
    summary: string;
    visibility: Visibility;
    promotion: 'gm_context' | 'mechanical_candidate';
  }>;
};
```

### Assembly rules

- only include active or open records
- include records that directly match current scene refs
- include records that directly match party character refs
- include campaign-wide promoted records
- exclude unpromoted inactive background state from normal turn packets
- bound each category separately
- prefer:
  - explicit promotion
  - active or open status
  - direct relevance to current scene refs
  - recent updates

### Scene thread rule

`scene.openThreads` remains short-lived scene framing owned by `SceneState`.

Epic 7 durable threads are separate.

There must be no automatic migration from `scene.openThreads` into durable narrative threads. Durability requires explicit Epic 7 mutation.

This keeps promotion from scene narration into durable runtime context explicit.

## 13. Audit And Explainability

Every Epic 7 write should mirror into `event_log` with:

- record visibility
- active `turnId`
- active `policyVersionId`

### Required mirrored event kinds

- `narrative_ref_registered`
- `relationship_state_changed`
- `narrative_consequence_recorded`
- `narrative_thread_changed`
- `narrative_state_promoted`
- `narrative_state_resolved`

### Resolution event payload rule

`narrative_state_resolved` should include:

- `stateType`
- `stateId`
- `fromStatus`
- `toStatus`
- `reasonCode`
- optional `replacementStateId`

### `/audit`

Epic 7 mirrored events are first-class owner-audit material, just like runtime resource or cadence events.

### `/explain-turn`

When narrative state materially influences a ruling, explanations should reference the state ids explicitly.

Recommended explanation shape:

- `decisionKind: narrative_influence`
- concise summary of the causal link
- linked `stateIds`
- linked `outcomeEventId`
- normal turn and policy metadata

This makes behind-the-screen causality inspectable without exposing hidden state during play.

## 14. Resolution, Cadence, And Policy Seams

### Resolution seam

Epic 7 should not make `src/resolution/` consult narrative tables directly in v1.

Approved boundary:

- narrative state becomes bounded runtime context
- promoted records may be marked `mechanical_candidate`
- the GM or a future deterministic helper may translate that into existing resolution inputs:
  - advantage or disadvantage counts
  - passive choice
  - auto-resolution
  - success-with-cost framing
- audit and explanations record which state ids supported the ruling

This preserves the current split between deterministic mechanical evaluation and structured fictional context.

### Cadence seam

Epic 7 should not create a second time or expiry engine.

For v1:

- no automatic narrative expiry engine
- optional cadence-facing metadata may be added later if implementation pressure warrants it
- cadence remains the authoritative timing model

### Policy seam

Epic 7 should reuse existing policy fields rather than adding a broad new policy section immediately.

Relevant existing pressure points:

- `failForward`
- `informationGenerosity`
- `rewardCadence`

Narrative-state visibility and promotion should be explicit per record, not driven by a parallel narrative policy subsystem in v1.

## 15. Acceptance Criteria

Epic 7 is done at the platform level when:

- the runtime can persist typed relationship, consequence, and thread records
- `npc` and `location` refs can be made campaign-valid without a general entity graph
- narrative-state writes are semantic, deterministic, and auditable
- bounded narrative state appears in the GM packet through explicit promotion and relevance rules
- hidden and public narrative state is durable and available to `/audit`
- `/explain-turn` can link narrative state to later rulings
- modules can declare role-aware narrative kind vocabularies without adding executable mechanics

## 16. Implementation Slices For The Follow-On Plan

The implementation plan should break the work into these slices:

1. persistence and ref resolution
2. narrative-state services and tool surface
3. runtime context projection
4. audit and explain integration
5. module seam and validation

The plan should keep those slices independent enough for focused tests and review.
