# Codex DM Table Policy And Audit Design

Date: 2026-04-19
Status: Draft approved in conversation, written for review

## 1. Summary

This spec defines the combined design for:

- `Epic 6: Table-Style And DM Judgment Policy`
- `Epic 8: Explainability And Behind-The-Screen Audit`

The approved direction is:

- use a fixed, platform-owned core policy schema
- keep the schema narrow and reusable across systems
- separate formal mechanics from table-style judgment policy
- stage the work in three phases:
  - `Phase A`: policy schema plus runtime load/resolve/apply
  - `Phase B`: policy change lifecycle and operator commands
  - `Phase C`: audit and explain surfaces with durable turn linkage
- keep this spec at the policy/audit envelope layer
- leave detailed resolution payloads to the separate Epic 2 / Epic 3 work

This is a platform design. It does not define D&D rules content and it does not take ownership of resolution-engine payload design.

## 2. Goals

### Primary goals

- Support different DM table styles without rewriting the entire prompt stack per campaign.
- Distinguish clearly between engine-enforced policy and prompt-guided policy.
- Make the active policy version explicit and durable at runtime.
- Support versioned policy changes that activate from the next turn boundary.
- Provide owner-facing audit and turn explanation surfaces for hidden or policy-relevant rulings.
- Preserve secrecy during play while keeping hidden rulings inspectable later.
- Keep the policy contract platform-owned and system-agnostic.

### Non-goals

- Defining D&D-specific policy fields
- Designing module-defined policy extensions in this epic
- Replacing the event log with a completely different persistence model
- Designing the detailed event payloads for checks, passive resolution, advantage grants, or fail-forward consequences
- Building a full UI or form workflow for policy editing
- Changing the separate Epic 2 / Epic 3 resolution-engine ownership boundaries

## 3. Scope And Parallel-Work Boundaries

This planning pass is intentionally scoped to parallel work in the `epic-6-table-policy` worktree.

### In scope

- campaign policy schema design
- runtime policy loading and summary boundaries
- policy version lifecycle semantics
- minimal operator command surface for policy management
- durable turn linkage needed for explanation and audit
- owner-facing `/audit` and `/explain-turn` surfaces

### Out of scope

- resolution primitives and their detailed payloads
- advantage, passive, and no-roll engine behavior details
- combat/time modeling
- module extension validation

### Cross-epic dependency rule

This spec may require narrow hooks from later engine work, but it should not redesign those epics. If a shared contract is needed, it must stay minimal and envelope-only.

## 4. Core Decisions

### 4.1 Policy remains campaign-owned

Table-style and DM judgment policy belongs to the campaign, not to the system module.

The system module continues to own:

- formal mechanics
- rules text and rules lookup data
- system-defined action semantics

The campaign policy continues to own:

- disclosure defaults
- fail-forward intensity
- information generosity
- narration/tone preferences that affect GM behavior
- other reusable table-style choices

### 4.2 Fixed platform schema only

This epic defines one narrow core policy schema owned by the platform.

There are no module-defined policy fields in this epic. A future extension point may be reserved in documentation, but runtime loading and validation remain strict and platform-owned for now.

### 4.3 Artifact version and schema version are distinct

To avoid conflating campaign revision history with contract evolution, each policy document carries:

- `schemaVersion`: version of the policy file contract
- `version`: campaign-local policy artifact version

The filename, database selector, and YAML `version` field must agree.

### 4.4 Policy is resolved once per turn

Each gameplay turn runs against exactly one active policy version captured at turn start.

Policy activation never changes the governing policy for a turn that has already started.

### 4.5 Owner audit is a platform invariant

Policy may control what players see during normal play. It does not control whether the campaign owner can inspect hidden mechanics later.

Owner auditability remains a platform guarantee.

### 4.6 Explanation stays envelope-first

This epic defines the durable linkage and owner-facing explanation envelopes, not the detailed mechanics payloads. Future resolution events can plug into this model by emitting the required linkage fields.

## 5. Policy Model

### 5.1 Canonical storage

Policy files remain file-backed and versioned at:

- `campaigns/<campaign-id>/policy/policy.vN.yaml`

SQLite remains the canonical selector for the active policy version through the campaign record.

### 5.2 Recommended schema shape

Approved baseline:

```yaml
schemaVersion: 1
version: 3

engine:
  locale: pl
  showDcs: false
  allowHiddenRolls: true

judgment:
  rollDisposition: standard
  failForward: soft
  informationGenerosity: medium
  retreatSafetyValve: soft
  rewardCadence: standard

tone:
  narrationDensity: rich
  npcWarmth: warm
  kidSafetyLevel: cautious
```

### 5.3 Engine-enforced policy fields

These are consumed by runtime code and deterministic mechanics boundaries, not only by prompt prose.

Initial core fields:

- `engine.locale`
- `engine.showDcs`
- `engine.allowHiddenRolls`

The engine layer may grow later, but only for reusable cross-system controls.

### 5.4 Prompt-guided policy fields

These shape GM judgment and presentation rather than directly mutating deterministic mechanics.

Initial core fields:

- `judgment.rollDisposition`
- `judgment.failForward`
- `judgment.informationGenerosity`
- `judgment.retreatSafetyValve`
- `judgment.rewardCadence`
- `tone.narrationDensity`
- `tone.npcWarmth`
- `tone.kidSafetyLevel`

These fields should remain narrow, stable, and reusable across systems.

### 5.5 Reserved future extension point

The document may reserve a future `extensions` concept in prose, but this epic does not define, validate, or accept module extensions at runtime.

The loader should stay strict and reject unknown fields.

## 6. Phase A: Runtime Load, Resolve, And Apply

### 6.1 Runtime resolution flow

At turn bootstrap the runtime should:

1. load the pinned system module version
2. load the campaign policy file selected by `active_policy_version`
3. validate the policy strictly
4. resolve a full runtime policy object
5. derive a narrower GM-facing policy summary
6. build the context packet and GM instructions
7. execute the turn against that captured policy version

### 6.2 Full policy vs GM-facing summary

The runtime should distinguish between:

- the full resolved policy object used by the application
- the narrower policy summary injected into GM instructions and context packets

This keeps internal policy semantics more stable than the exact prompt-facing summary format.

### 6.3 Failure rules

The loader should fail hard when:

- the pinned policy file is missing
- the YAML version does not match the requested version
- `schemaVersion` is unsupported
- required fields are missing
- enum values are invalid
- unknown fields are present
- locale or file-derived segments are unsafe for path use

There should be no fallback to another policy version.

### 6.4 Runtime invariants

- one campaign resolves one active policy version per turn
- hidden mechanics remain hidden during play when policy requires it
- audit visibility remains durable and available to owner surfaces
- modules do not inject their own policy fields in this phase

## 7. Phase B: Policy Change Lifecycle

### 7.1 Lifecycle states

Policy authoring and activation should be treated as separate durable facts.

Each policy version should have a lifecycle state:

- `draft`
- `active`
- `superseded`

This allows the platform to represent:

- which versions exist
- which version will govern the next turn
- which version governed a specific past turn

### 7.2 Canonical selectors

Approved model:

- policy file contents remain canonical in `policy.vN.yaml`
- campaign-level activation remains canonical in SQLite through `active_policy_version`
- policy history metadata should record lifecycle facts such as creation and activation timestamps

### 7.3 Version creation

Creating a new policy version should be append-only:

- copy the currently active version
- apply one or more validated field changes
- write `policy.vN+1.yaml`
- record version metadata as `draft`

Existing policy files are immutable after acceptance.

### 7.4 Activation semantics

`/policy activate <version>` is the only action that changes the campaign's active policy selector.

Activation rules:

- activation applies from the next turn boundary
- activation never mutates a turn already in progress
- reactivating an older valid version is allowed
- activation must fail if the target version file is missing or invalid

### 7.5 Policy change events

Policy lifecycle changes must be durable and inspectable.

The lifecycle should emit one durable event kind:

- `policy_change`

With a required `changeKind` field:

- `version_created`
- `version_activated`

This keeps the lifecycle queryable without forcing consumers to union multiple event kinds for the same concept.

### 7.6 Minimal operator command surface

This epic should define operator-oriented commands only:

- `/policy show`
- `/policy diff <from> <to>`
- `/policy set <path> <value>`
- `/policy activate <version>`

These commands are operational controls for the campaign owner or operator. They should not broaden into full UI or freeform editing flows in this epic.

Expected semantics:

- `/policy show` reports the active version and a compact summary of the active policy
- `/policy diff <from> <to>` shows field-level differences between two versions
- `/policy set <path> <value>` validates the change and writes the next draft version
- `/policy activate <version>` updates the campaign selector for the next turn boundary

### 7.7 Turn identity requirement

The current session-scoped event log is not enough for strong explanation and policy linkage.

This epic should introduce a durable turn identity record with at least:

- `turnId`
- `sessionId`
- `sequence`
- `policyVersionId`
- `startedAt`
- `completedAt`
- `status`

Recommended `status` values:

- `in_progress`
- `completed`
- `failed`

For minimal shared-contract stability, `policyVersionId` should mean the active campaign policy version integer captured at turn start, not a new global UUID.

## 8. Phase C: Audit And Explain Surfaces

### 8.1 Raw events vs owner-facing explanations

The append-only event log should remain the low-level durable ledger. It should no longer be treated as the direct owner-facing explanation format.

Instead, the platform should support an owner-facing explanation layer keyed by `turnId`.

### 8.2 Explanation envelope

Each explanation-bearing ruling or hidden decision may produce:

- one raw event log entry
- zero or one owner-facing explanation envelope linked to that event and turn

Required envelope fields:

- `explanationRef`
- `eventId`
- `turnId`
- `policyVersionId`
- `visibility`
- `decisionKind`
- `summary`
- `outcomeRef` or equivalent linkage to the resulting narrative/mechanical outcome

### 8.3 Visibility model

This epic keeps the current visibility values:

- `public`
- `gm_hidden`
- `owner_audit`
- `reveal_later`

Policy may affect player-facing concealment. It does not suppress owner-facing inspection.

### 8.4 `/audit`

`/audit` should become the session-level owner index of non-public decision records.

Requirements:

- query durable storage, not only a short recent-event window
- return structured audit entries, not raw JSON dumps of the event log
- show at least:
  - `turnId`
  - `decisionKind`
  - `visibility`
  - `policyVersionId`
  - `summary`
- sort newest-first for operator use

### 8.5 `/explain-turn`

Add:

- `/explain-turn <turn-id|latest>`

This should return a single-turn explanation dossier containing:

- the turn identity
- the policy version captured at turn start
- the current active policy version if different
- references to the player input and resulting GM outcome for that turn
- grouped explanation envelopes for hidden or policy-relevant decisions
- an explicit empty-state message when no such decisions were recorded

Past turns must always be explained against the policy version active when the turn started.

### 8.6 No heuristic reconstruction

Audit and explain surfaces must not infer policy usage from recap text or by guessing from adjacent `player_input` and `gm_response` events.

They should rely on durable turn records and explicit linkage.

## 9. Required Hooks From Epic 2 / Epic 3

This is the only shared-contract note this spec should impose on the separate resolution-engine work.

Future engine or ruling events that want to participate in audit and explanation should emit or be durably linkable through:

- `eventId`
- `turnId`
- `policyVersionId`
- `visibility`
- `decisionKind`
- `explanationRef` or equivalent linkage

This spec does not define the detailed payloads for those events.

## 10. Data And Command Boundaries

### 10.1 Story vs mechanics boundary

This design preserves the repo invariant that storytelling and durable mechanics remain separate.

- policy can shape how the GM judges and explains
- policy cannot justify hidden durable state mutation without deterministic tool support
- detailed mechanical resolution remains outside this spec

### 10.2 Command boundary

The command surface in this epic is intentionally narrow:

- operational policy commands
- owner audit command
- owner explain-turn command

This is enough to make the lifecycle and audit model real without broadening into a general admin console.

## 11. Testing Implications

At minimum, the eventual implementation should include coverage for:

- strict policy schema loading and rejection paths
- bootstrap/runtime policy summary assembly
- cross-campaign policy isolation
- draft vs active policy lifecycle semantics
- next-turn activation behavior
- policy change durability
- turn-to-policy version linkage
- `/audit` durability beyond a short event window
- `/explain-turn` using captured turn policy version rather than the currently active one

Likely primary test touchpoints:

- `tests/policy/policy-loader.test.ts`
- `tests/app/live-session.test.ts`
- `tests/gm/codex-gm.test.ts`
- `tests/audit/turn-audit.test.ts`

Additional targeted tests will likely be needed once turn identity and policy lifecycle persistence are introduced.

## 12. Phased Delivery Intent

This spec intentionally describes the full policy lifecycle while preserving staged delivery:

1. `Phase A`: define and apply the fixed core policy schema at runtime
2. `Phase B`: add version creation, activation semantics, and minimal operator commands
3. `Phase C`: add durable owner-facing audit and explain surfaces tied to turn identity and policy version

That staging keeps the policy contract coherent without forcing one giant implementation batch.
