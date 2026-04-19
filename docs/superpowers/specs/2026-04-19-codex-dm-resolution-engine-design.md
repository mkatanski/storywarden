# Codex DM Resolution Engine Design

Date: 2026-04-19
Status: Draft approved in conversation, written for review

## 1. Summary

This spec defines one shared design for:

- `Epic 2: Resolution Engine`
- `Epic 3: Advantage, Passive, And Auto-Resolution Semantics`

The goal is to add a reusable deterministic resolution layer that system modules can drive without pulling table-style judgment, narration, or audit explanation into the core engine.

The approved direction is:

- Epic 2 defines a stable mechanical resolution envelope
- Epic 2 supports rolled and hidden-roll resolution for checks, saves, attacks, and contests
- Epic 2 returns both mechanical facts and a minimal outcome classification layer
- Epic 3 extends the same request/result contract with advantage, disadvantage, passive, and auto-resolution paths
- Epic 6 decides when table-style interpretations such as `success_with_cost` are allowed
- Epic 8 decides how hidden mechanics are explained and serialized for owner-facing audit surfaces

This is a platform design, not a D&D content design and not a policy/audit design.

## 2. Goals

### Primary goals

- Add a deterministic reusable resolution subsystem for structured mechanics.
- Keep the engine system-agnostic while allowing modules to drive numeric inputs.
- Support four narrow resolution profile kinds:
  - checks
  - saves
  - attacks
  - contests
- Return durable mechanical results the GM can narrate from.
- Preserve a stable seam for later policy and explainability work.
- Keep Epic 3 layered on top of Epic 2 contracts rather than reopening them.

### Non-goals

- Designing the full declarative action DSL from the system-module design
- Broadening module authoring into `actions/*.yaml`
- Deciding when a roll should be called for at the table
- Defining fail-forward policy rules
- Designing `/audit` or `/explain-turn` output formats
- Applying damage, conditions, resource costs, or other downstream mutations
- Authoring D&D classes, monsters, or spells

## 3. Core Design Decisions

### 3.1 The resolution engine owns the stable envelope

Epic 2 should add a dedicated `src/resolution/` subsystem with one normalized internal service and four narrow deterministic entry points:

- `resolve_check`
- `resolve_save`
- `resolve_attack`
- `resolve_contest`

The resolution service owns the stable request and result contracts. The module profile layer only supplies deterministic numeric inputs and comparison rules.

### 3.2 Epic 2 includes a minimal outcome classification layer

Epic 2 should return:

- mechanical facts:
  - roll data
  - modifiers
  - totals
  - targets
  - visibility
  - source of resolution
- minimal classification:
  - `success`
  - `failure`
  - `success_with_cost`

This label is intentionally narrow. The engine records the label, but does not decide:

- when `success_with_cost` is permitted
- how it is narrated
- how it is explained in audit surfaces
- what broader table-style meaning it carries

That work belongs to later policy and explainability epics.

### 3.3 `sourceOfResolution` is future-shaped from day one

The shared enum should be stable from Epic 2 onward:

- `rolled`
- `hidden_roll`
- `passive`
- `auto`

Epic 2 executes only `rolled` and `hidden_roll`.

Epic 3 enables `passive` and `auto` on the same contract.

### 3.4 Resolution profiles stay intentionally small

The module surface for Epic 2 and Epic 3 should remain far narrower than the long-term action DSL. Profiles may only:

- name a check, save, attack, or contest
- derive deterministic numeric inputs from character state or derived values
- define comparison semantics such as ties in contests

Profiles do not:

- branch
- mutate state
- run formulas beyond simple summation of terms
- define narration
- define policy
- define visibility rules

### 3.5 Policy and explainability remain separate

This design preserves the repo's mechanics-vs-judgment boundary:

- the resolution engine resolves mechanics
- campaign policy decides table behavior
- audit/explainability layers decide owner-facing explanation

No policy-schema expansion is required in this epic.

## 4. Resolution Result Envelope

Epic 2 should own one stable result shape that later epics can reference without changing semantics.

Recommended shape:

```ts
type ResolutionKind = 'check' | 'save' | 'attack' | 'contest';

type SourceOfResolution =
  | 'rolled'
  | 'hidden_roll'
  | 'passive'
  | 'auto';

type OutcomeClassification =
  | 'success'
  | 'failure'
  | 'success_with_cost';

type ResolvedRoll = {
  notation: string;
  seed: number;
  rolls: number[];
  kept: number[];
  dropped?: number[];
  modifier: number;
  total: number;
  naturalD20?: number;
};

type ResolvedTarget =
  | { kind: 'dc'; label?: string; value: number; visibility: 'public' | 'hidden' }
  | { kind: 'armor_class'; label?: string; value: number; visibility: 'public' | 'hidden' }
  | {
      kind: 'opposed_total';
      participant: 'opponent';
      value: number;
      visibility: 'public' | 'hidden';
    };

type ResolutionModifier = {
  label: string;
  value: number;
  source: 'profile' | 'module_sheet' | 'derived_cache' | 'ad_hoc';
};

type ResolutionResult = {
  kind: ResolutionKind;
  profileId: string;
  sourceOfResolution: SourceOfResolution;
  rollVisibility: 'public' | 'hidden';
  classification: OutcomeClassification;
  actorCharacterId?: string;
  opponentCharacterId?: string;
  rolls: ResolvedRoll[];
  modifiers: ResolutionModifier[];
  total?: number;
  target?: ResolvedTarget;
  specialFlags: Array<'nat_1' | 'nat_20'>;
  appliedRollMode?: 'normal' | 'advantage' | 'disadvantage';
  reasonCode?: string;
};
```

### Result-envelope rules

- Epic 2 populates `sourceOfResolution` only with `rolled` or `hidden_roll`.
- Epic 2 stores explicit `rollVisibility`; it is not inferred later.
- `rollVisibility` is an aggregate field:
  - `hidden` if any contributing roll in the result is hidden
  - otherwise `public`
- passive and auto results should still set `rollVisibility` to `public` because no hidden roll occurred
- for contests, the envelope is actor-centric:
  - `total` is the actor-side resolved total
  - `sourceOfResolution` describes the actor-side resolution path
  - the opponent-side resolved value is stored in `target` as `opposed_total`
- `target.visibility` is recorded independently from `rollVisibility`.
- `success_with_cost` is a stored mechanical label, not a narration directive.
- `specialFlags` are facts only. This spec does not decide how nat 1 or nat 20 should affect table narration or policy.
- `appliedRollMode` and `reasonCode` exist in the shared contract so Epic 3 can extend behavior without changing the shape.

## 5. Minimal Module Profile Contract

### 5.1 Minimal shared contract change

The only shared module-contract addition required for Epic 2 and Epic 3 should be an optional `resolution` block in `module.yaml`:

```yaml
resolution:
  profiles: resolution/profiles.yaml
```

This change is intentionally minimal and should be called out explicitly because other worktrees may need to reference it.

### 5.2 Profile scope

`resolution/profiles.yaml` should define only four profile kinds:

- `check`
- `save`
- `attack`
- `contest`

Each profile may derive deterministic numeric inputs from:

- `actor.moduleSheet`
- `actor.derivedCache`
- `opponent.moduleSheet`
- `opponent.derivedCache`
- numeric constants

The only numeric composition needed in Epic 2 is `sum`.

### 5.3 Recommended profile schema

```ts
type NumericTerm =
  | {
      label: string;
      source: 'module_sheet' | 'derived_cache';
      scope: 'actor' | 'opponent';
      path: string;
      default?: number;
    }
  | {
      label: string;
      source: 'constant';
      value: number;
    };

type SummedValue = {
  terms: NumericTerm[];
};

type ResolutionProfile =
  | {
      id: string;
      kind: 'check' | 'save';
      modifier: SummedValue;
      passive?: SummedValue;
    }
  | {
      id: string;
      kind: 'attack';
      modifier: SummedValue;
      target: {
        label: string;
        source: 'module_sheet' | 'derived_cache';
        scope: 'opponent';
        path: string;
        default?: number;
        targetKind: 'armor_class' | 'dc';
      };
    }
  | {
      id: string;
      kind: 'contest';
      actorModifier: SummedValue;
      opponentModifier: SummedValue;
      ties: 'actor_wins' | 'opponent_wins';
      actorPassive?: SummedValue;
      opponentPassive?: SummedValue;
    };
```

### 5.4 Profile-boundary rules

- Check and save profiles define modifiers, not DC selection.
- Attack profiles may define how to read the opponent's numeric target, but not whether it is shown or hidden.
- Contest profiles define both sides' deterministic modifiers and tie behavior.
- Profiles should prefer `derivedCache` when the module already computes totals.
- The engine must not infer system semantics such as "ability plus proficiency" from raw sheet fields.

### 5.5 Example authored shape

```yaml
profiles:
  - id: stealth
    kind: check
    modifier:
      terms:
        - label: Stealth total
          source: derived_cache
          scope: actor
          path: /checks/stealth/total
    passive:
      terms:
        - label: Passive stealth
          source: derived_cache
          scope: actor
          path: /checks/stealth/passive

  - id: dex_save
    kind: save
    modifier:
      terms:
        - label: Dexterity save
          source: derived_cache
          scope: actor
          path: /saves/dex/total

  - id: longsword_attack
    kind: attack
    modifier:
      terms:
        - label: Longsword attack bonus
          source: derived_cache
          scope: actor
          path: /attacks/longsword/hit_bonus
    target:
      label: Armor Class
      targetKind: armor_class
      source: derived_cache
      scope: opponent
      path: /defense/armor_class

  - id: grapple_contest
    kind: contest
    actorModifier:
      terms:
        - label: Athletics total
          source: derived_cache
          scope: actor
          path: /checks/athletics/total
    opponentModifier:
      terms:
        - label: Acrobatics total
          source: derived_cache
          scope: opponent
          path: /checks/acrobatics/total
    ties: opponent_wins
```

## 6. Runtime Request Contract

Epic 2 should expose four MCP tools that map directly to the internal service:

- `resolve_check`
- `resolve_save`
- `resolve_attack`
- `resolve_contest`

Each tool should accept a mechanics-only request shape.

Recommended request types:

```ts
type RequestedClassification = 'success_with_cost';

type RollEdgeInput = {
  advantageCount: number;
  disadvantageCount: number;
};

type ParticipantRequest =
  | {
      source: 'rolled' | 'hidden_roll';
      seed: number;
      edge?: RollEdgeInput;
    }
  | {
      source: 'passive';
      reasonCode: string;
    }
  | {
      source: 'auto';
      reasonCode: string;
    };

type CheckOrSaveRequest = {
  profileId: string;
  actorCharacterId: string;
  actor: ParticipantRequest;
  target: {
    kind: 'dc';
    value: number;
    label?: string;
    visibility: 'public' | 'hidden';
  };
  requestedClassification?: RequestedClassification;
};

type AttackRequest = {
  profileId: string;
  actorCharacterId: string;
  opponentCharacterId: string;
  actor: ParticipantRequest;
  targetVisibility: 'public' | 'hidden';
  targetLabel?: string;
  targetOverride?: {
    kind: 'armor_class' | 'dc';
    value: number;
  };
  requestedClassification?: RequestedClassification;
};

type ContestRequest = {
  profileId: string;
  actorCharacterId: string;
  opponentCharacterId: string;
  actor: ParticipantRequest;
  opponent: ParticipantRequest;
  requestedClassification?: RequestedClassification;
};
```

### Request-contract rules

- Epic 2 accepts only `rolled` and `hidden_roll`.
- Epic 2 rejects `passive` and `auto` with a typed deterministic error such as `resolution source not yet supported`.
- Epic 3 enables `passive` and `auto` on the same request contract.
- Checks and saves use caller-supplied DC targets.
- Attacks use profile-derived targets by default, with an optional explicit override.
- Contests keep both participants explicit so Epic 3 can later support mixed modes such as rolled vs passive.

## 7. Classification And Comparison Rules

### 7.1 Mechanical default

The default classification should be purely mechanical:

- met or exceeded target: `success`
- failed to meet target: `failure`
- won contest comparison: `success`
- lost contest comparison: `failure`

### 7.2 Narrow override

Epic 2 should accept only one requested override:

- `requestedClassification: success_with_cost`

Rules:

- it is valid only on a mechanical success path
- it is invalid on a mechanical failure path
- the engine stores the label but does not interpret it

This provides the seam Epic 6 needs without importing policy behavior into the engine.

### 7.3 Nat 1 / nat 20 handling

Epic 2 should record nat-1 and nat-20 facts when the kept roll contains a single d20 result.

Rules:

- record `nat_1` when the kept natural d20 is `1`
- record `nat_20` when the kept natural d20 is `20`
- do not attach any broader meaning in Epic 2

Whether nat-1 or nat-20 carry special system consequences remains a later system and policy concern.

## 8. Epic 3 Extensions

Epic 3 extends the same contract rather than changing it.

### 8.1 Advantage and disadvantage

Epic 3 enables the optional `edge` block on rolled participants.

Rules:

- both `advantageCount` and `disadvantageCount` greater than zero cancel to normal
- only advantage present means roll `2d20` and keep the highest
- only disadvantage present means roll `2d20` and keep the lowest
- the engine stores raw rolls, kept rolls, dropped rolls, and `appliedRollMode`

This keeps advantage and disadvantage as first-class mechanical facts rather than hidden caller behavior.

### 8.2 Passive paths

Epic 3 enables `source: 'passive'` where the profile provides a passive value.

Rules:

- no dice are rolled
- `rolls` is empty
- `total` is the derived passive value
- `sourceOfResolution` is `passive`
- `reasonCode` is required

### 8.3 Auto paths

Epic 3 enables `source: 'auto'` with a required `reasonCode` for:

- `resolve_check`
- `resolve_save`
- `resolve_attack`

To keep scope narrow, Epic 3 supports:

- `success`
- `success_with_cost`

for auto paths, but does not introduce a broader no-roll taxonomy.

The engine records the fact that resolution was automatic. It does not decide whether a table policy should have allowed that path.

Rules:

- auto paths default to `success`
- callers may request `success_with_cost`
- auto paths do not introduce a separate automatic-failure category in this epic
- `resolve_contest` continues to support rolled and passive participant modes only in this phase

## 9. Persistence And Runtime Integration

### 9.1 Integration path

Epic 2 and Epic 3 should integrate through the existing deterministic runtime path:

- extend `loadSystemModule(...)` with optional resolution-profile loading
- add a dedicated `src/resolution/` subsystem
- extend `createToolRegistry(...)`
- extend `createPersistentToolRegistry(...)`
- expose the four new tools in `src/mcp/server.ts`
- let `src/app/bootstrap.ts` use the same registry path for live sessions and tests

### 9.2 Persistence model

No new resolution aggregate table is needed in Epic 2 or Epic 3.

Resolution outcomes are turn-scoped deterministic records and should persist through the existing event log.

Recommended event:

```ts
type ResolutionResolvedEvent = {
  kind: 'resolution_resolved';
  payload: ResolutionResult;
  visibility: 'public' | 'gm_hidden' | 'owner_audit';
};
```

### 9.3 Event visibility rule

Epic 2 should decide only whether the stored payload itself is public or hidden.

Narrow rule:

- if any hidden mechanical fact is present in the payload, the event must not be stored as `public`
- otherwise it may be stored as `public`

Initial implementation rule:

- Epic 2 may store all non-public `resolution_resolved` events as `gm_hidden`
- richer splitting between `gm_hidden` and `owner_audit` can be added later without changing the payload shape

Epic 8 can later decide how owner-facing explanation or turn-level summaries should present the event.

### 9.4 No context-packet expansion required

The GM already receives the tool result synchronously during a turn. Epic 2 and Epic 3 do not require `ContextPacket` changes.

Later recap or explainability work may decide to summarize recent resolution events, but that should not be part of this epic.

## 10. Shared Interfaces For Epic 6 And Epic 8

The following interfaces are safe for the Epic 6 + Epic 8 worktree to reference:

- `ResolutionResult`
- `SourceOfResolution`
- `OutcomeClassification`
- `ResolutionResult.kind`
- `ResolutionResult.profileId`
- `ResolutionResult.classification`
- `ResolutionResult.rollVisibility`
- `ResolutionResult.target`
- `ResolutionResult.modifiers`
- `ResolutionResult.specialFlags`
- `ResolutionResult.appliedRollMode`
- `ResolutionResult.reasonCode`
- event kind `resolution_resolved`

The following concerns are explicitly out of scope here and should remain owned by later work:

- when `success_with_cost` is allowed by policy
- how classifications are narrated
- how resolution outcomes are explained in `/audit` or `/explain-turn`
- broader table-style interpretation of passive or auto paths
- richer consequence categories beyond `success`, `failure`, and `success_with_cost`

## 11. File Structure Direction

The resolution subsystem should be kept focused and separate from broader action authoring:

- `src/resolution/types.ts`
- `src/resolution/profile-loader.ts`
- `src/resolution/evaluator.ts`
- `src/resolution/service.ts`

Likely integration files:

- `src/modules/types.ts`
- `src/modules/module-loader.ts`
- `src/engine/tool-registry.ts`
- `src/engine/persistent-tool-registry.ts`
- `src/mcp/server.ts`
- `tests/modules/module-loader.test.ts`
- `tests/engine/tool-registry.test.ts`
- `tests/app/live-session.test.ts`
- new `tests/resolution/*`

This keeps the work bounded and avoids leaking into a general `actions/` execution engine.

## 12. Testing Requirements

### Epic 2 coverage

Epic 2 should ship with tests covering at least:

- module-loader acceptance and rejection of `resolution/profiles.yaml`
- numeric term evaluation from:
  - `moduleSheet`
  - `derivedCache`
  - constants
- check, save, attack, and contest resolution happy paths
- caller-supplied DCs vs profile-derived attack targets
- public vs hidden roll visibility in result envelopes
- `success_with_cost` accepted only on mechanical success paths
- nat-1 and nat-20 flag recording
- durable `resolution_resolved` event emission through the persistent registry

### Epic 3 coverage

Epic 3 should add tests covering at least:

- advantage and disadvantage keep/drop behavior
- cancellation when both advantage and disadvantage are present
- passive resolution with no dice rolls and required `reasonCode`
- mixed contest modes such as rolled vs passive
- auto success and auto success-with-cost paths
- unsupported source rejection in Epic 2, then enabled behavior in Epic 3 without changing tool names or the result shape

## 13. Phased Delivery

### Phase 1: Epic 2 rolled-resolution core

Build:

- optional `resolution.profiles` module contract
- profile loading and validation
- numeric term evaluation
- `resolve_check`
- `resolve_save`
- `resolve_attack`
- `resolve_contest`
- rolled and hidden-roll support only
- minimal classification layer
- nat-1 and nat-20 flag recording
- durable `resolution_resolved` event logging

Dependencies:

- existing Epic 1 character runtime
- `moduleSheet`
- `derivedCache`
- deterministic dice

### Phase 2: Epic 3 semantic extensions

Extend the same contracts with:

- advantage
- disadvantage
- passive
- auto-resolution
- `appliedRollMode`
- `reasonCode`

Do not:

- replace tool names
- replace the result envelope
- broaden into policy or audit design

## 14. Out Of Scope For Later Epics

This spec intentionally does not solve:

- broader declarative action execution
- downstream mutations such as damage or resource spending
- fail-forward policy rules
- no-roll decision policy
- explain-turn summaries
- narrative consequence state
- relationship-state-driven advantage grants as durable authored data

Those belong to later platform epics and the eventual system-content work.

## 15. Result

When Epic 2 and Epic 3 are complete, `codex-dm` should be able to:

- resolve structured checks, saves, attacks, and contests deterministically
- record stable mechanical result envelopes that the GM can narrate from
- distinguish rolled, hidden-roll, passive, and auto resolution paths
- treat advantage and disadvantage as explicit mechanical facts
- preserve a narrow seam for later policy and explainability work
- support future serious system modules without forcing a full action DSL into this phase
