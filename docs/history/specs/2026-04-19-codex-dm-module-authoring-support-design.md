# Codex DM Module Authoring Support Design

Date: 2026-04-19
Status: Draft approved in conversation, written for review

## 1. Summary

This spec defines `Epic 9: Module Authoring Support`.

The goal is to make writing serious system modules practical without turning the
core platform into a D&D-first engine and without reopening broader runtime
mechanics work that was intentionally deferred in earlier epics.

The approved direction is:

- keep the current shipped module contract as the canonical runtime contract
- add a first-class author-facing validation entrypoint
- back that entrypoint with shared library validation code rather than a second
  bespoke validation stack
- tighten cross-file validation and diagnostics for the existing module-owned
  primitives
- add authoring-only example patterns that run against real existing runtime
  primitives
- keep `systems/example-fantasy/0.2.0/` as the minimal smoke pack and add one
  richer non-D&D reference pack
- document future extension points explicitly instead of silently broadening
  runtime scope

This is an authoring-support epic. It does not implement the first D&D module,
does not add an executable `actions/*.yaml` engine, and does not introduce new
core mechanics beyond stronger validation and authoring seams around already
shipped primitives.

## 2. Context And Drift

The current codebase is ahead of some of the older planning documents.

As of `main@859a8e3`, the platform already includes:

- Epic 1 character runtime and module-owned sheet storage
- Epic 2 resolution engine
- Epic 3 advantage, passive, and auto-resolution semantics
- Epic 4 resource, effect, and recovery engine
- Epic 5 combat, initiative, and time model
- Epic 6 table-policy lifecycle
- Epic 8 owner-audit and explain-turn plumbing

`docs/platform-readiness-epics.md` reflects some of that progress, but parts of
the older system-module planning still describe a broader contract than what the
runtime actually shipped.

The most important drift is in
`docs/superpowers/specs/2026-04-18-codex-dm-system-modules-design.md`, which
describes `actions/`, `progression/`, and `templates/` as if they are part of
the active `v1` module contract. They are not.

The implemented runtime contract today is the narrower one owned by:

- `src/modules/types.ts`
- `src/modules/module-loader.ts`
- `systems/README.md`

That shipped contract is:

- `module.yaml`
- `schema/character.yaml`
- `schema/resources.yaml`
- `schema/effects.yaml`
- `creation/character.yaml`
- optional `resolution/profiles.yaml`
- optional `cadence/definitions.yaml`
- `rules/*.yaml`
- `prompts/<locale>/*.md`

Epic 9 should standardize around the implemented contract rather than quietly
reintroducing broader speculative surfaces.

## 3. Goals

### Primary goals

- Make module authoring practical and testable using the runtime seams that
  already exist.
- Give authors one repo-local validation workflow they can run without booting a
  live campaign.
- Catch cross-file module mistakes before runtime play.
- Produce coherent diagnostics for module authors instead of one thrown error at
  a time.
- Add example-based test patterns that execute real existing primitives rather
  than ad hoc test doubles.
- Provide one richer reference pack pattern beyond the tiny example module.
- Keep the platform system-agnostic and avoid leaking D&D concepts into core
  contracts.

### Non-goals

- Implementing the actual D&D system module
- Adding an executable action DSL
- Reopening `actions/*.yaml` as a runtime feature in Epic 9
- Adding new combat, resolution, recovery, or policy mechanics beyond validation
  and authoring support
- Promising a future universal derived-value engine
- Adding module generation or scaffolding
- Adding module-defined policy extensions
- Covering Epic 7 narrative consequence and relationship state

## 4. Current Gaps

The current platform gaps for Epic 9 are concrete and narrow:

1. There is no first-class author-facing validation workflow. Module validation
   happens only indirectly through runtime loading or subsystem tests.
2. Validation is mostly file-local rather than pack-integrity-level. Many cross-
   references are parsed but not checked against other module-owned files.
3. Pointer-bearing authoring fields are validated inconsistently across
   subsystems.
4. Diagnostics are service-oriented rather than module-author-oriented. Authors
   mostly get one thrown error at a time.
5. `systems/example-fantasy/0.2.0/` proves the minimum contract but does not
   show practical authoring patterns.
6. Existing tests prove subsystem behavior, but not that a module pack is
   authorable end to end.
7. `derivedCache` is a real current seam for authored resolution and pointer-
   backed runtime data, but the author-facing contract around it is still too
   implicit.
8. Runtime assembly is duplicated between bootstrap and the persistent tool
   registry, so Epic 9 should reuse shared validation logic rather than add a
   third divergent loading path.

## 5. Core Decisions

### 5.1 Validation-first, not mechanics-first

Epic 9 should focus on authoring ergonomics, validation, diagnostics, and
examples around the runtime mechanics that already exist. It should not add
speculative runtime complexity.

### 5.2 One repo-local author workflow

Epic 9 should add one repo-local command surface:

- `npm run module:check -- <system-id>`
- `npm run module:check -- <system-id>@<version>`

This command checks and diagnoses modules only. It does not generate module
files, mutate runtime state, or require a live campaign.

### 5.3 Shared validation library, not a bespoke second stack

The repo-local command must be backed by shared library code reused by runtime
load paths. Epic 9 should not create one validator for authors and another
independent validator for runtime boot.

The runtime loader should continue to fail hard, but both runtime callers and
`module:check` should rely on the same canonical validation and integrity rules.

### 5.4 The shipped runtime contract remains canonical

Epic 9 should treat the module contract implemented in `src/modules/types.ts`
and `src/modules/module-loader.ts` as the canonical contract for this phase.

The older `actions/`, `progression/`, and `templates/` ideas remain future
extension points in documentation only unless a later explicit epic revives
them.

### 5.5 Authoring-only examples stay outside the runtime manifest

Epic 9 may add an optional `examples/` directory inside a module, but examples
are authoring assets only. They are not part of the runtime manifest contract,
and live runtime boot should ignore them.

### 5.6 Example kinds are limited to existing primitives

Example files should be limited to the current shipped primitive types only:

- `character`
- `resolution`
- `resource`
- `effect`
- `recovery`
- `cadence`

Epic 9 should not add broader example kinds that imply unimplemented mechanics.

### 5.7 `derivedCache` seeding is allowed, but only as a temporary current seam

Examples may seed both `moduleSheet` and `derivedCache` because the current
platform already allows module-owned resolution profiles and pointer-backed
runtime data to depend on `derivedCache`.

However, the example contract must document this explicitly as a temporary
validation seam against the platform that exists today. It is not a promise of a
future universal derived-value engine.

### 5.8 Minimal smoke pack plus one practical reference pack

Epic 9 should preserve two distinct authoring fixtures:

- the current minimal smoke pack: `systems/example-fantasy/0.2.0/`
- one new richer non-D&D reference pack

The smoke pack proves the minimum supported contract. The reference pack shows
how to compose existing seams in a practical way.

### 5.9 `authoring/actions/` is only a future extension point

Epic 9 should not ship an `authoring/actions/` contract as a deliverable. The
spec may mention it only as a documented future extension point, not as required
module surface in this epic.

## 6. Validation And Diagnostics Design

### 6.1 Shared validation pipeline

Epic 9 should introduce a shared validation pipeline that can be reused by both
runtime loading and author-facing checks:

1. discover target modules
2. parse the manifest and referenced files
3. run file-type schema validation
4. run pack-wide integrity validation across loaded module data
5. emit normalized diagnostics
6. fail runtime callers on any errors

`module:check` should report aggregated diagnostics. Runtime boot should still
hard-fail on errors.

### 6.2 Diagnostics model

Epic 9 should use one normalized diagnostics shape such as:

```ts
type ModuleDiagnostic = {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  file?: string;
  path?: string;
  related?: Array<{
    file?: string;
    path?: string;
    message: string;
  }>;
};
```

Required properties of the diagnostics model:

- `code` is stable and machine-readable
- `message` is short and author-facing
- `file` and `path` are included whenever available
- cross-reference failures may include secondary related locations
- diagnostics are aggregated rather than fail-fast when possible

### 6.3 Error vs warning policy

The checker should be strict by default.

Hard `error`s include:

- invalid manifest structure
- invalid YAML or JSON Schema documents
- unresolved cross-file references
- duplicate ids in validated collections
- invalid JSON Pointers in authoring fields
- invalid bundled example or template characters

`warning`s are allowed only for suspicious but survivable authoring issues.
Epic 9 should keep warnings minimal. The default bias should be to fail early on
contract violations rather than defer them to runtime play.

### 6.4 Repo-local command behavior

The approved author workflow is:

- `npm run module:check -- <system-id>`
- `npm run module:check -- <system-id>@<version>`

The command should:

- discover the target module or modules
- run the shared validation pipeline
- print grouped diagnostics in a stable human-readable format
- exit non-zero when any `error` is present

This command is a thin entrypoint over shared validation code, not a new
parallel validation stack.

## 7. Contract Tightening For Existing Module Surfaces

Epic 9 should make the current contract stricter and more coherent rather than
broader.

### 7.1 Shared safe JSON Pointer validation

One shared safe JSON Pointer validator should be reused across:

- `character.mappings.displayName`
- `character.mappings.summary[]`
- `character.mappings.primaryTraits[]`
- `character.mappings.resourcePaths.*`
- character creation step `target`
- character creation operation `path`
- resource `character_pointer.path`
- resolution profile pointer terms

This removes the current inconsistency where some pointer-bearing fields are
checked carefully and others accept arbitrary strings.

### 7.2 Pack-integrity hard checks

Epic 9 should add the following hard validation rules:

- duplicate ids in cadence collections are rejected
- duplicate rule ids across all rule files are rejected
- `cadence.initiative.profileId` must reference an existing resolution profile
- `cadence.restKinds[].completionRecoveries[]` must reference declared recovery
  ids
- `effects[].duration.kind = step_count` must reference a declared cadence
  counter
- example/template characters validated by the pack must satisfy the module
  character schema

### 7.3 Runtime contract honesty

Epic 9 should explicitly preserve current runtime scope:

- no executable `actions/*.yaml`
- no `progression/*.yaml` module surface beyond the already shipped cadence
  contract
- no generic declarative action execution engine

This keeps the authoring contract aligned with what runtime services can
actually execute today.

## 8. Authoring-Only Examples

### 8.1 Location And ownership

Modules may optionally include:

- `examples/`

These files are authoring-only assets. They are not referenced from
`module.yaml`, and runtime module loading must ignore them.

### 8.2 Example contract

Each example file should:

- declare one of the approved existing primitive kinds
- optionally cite related `ruleIds`
- seed fixture inputs using real module-owned data shapes
- assert stable mechanical outputs only

Examples should avoid broad golden snapshots. Expected outputs should stay
explicit and narrow so failures remain readable and diagnostic.

### 8.3 Allowed expectations by kind

- `character`: schema-valid authored fixtures and import or reload expectations
- `resolution`: classifications, totals, targets, visibility, roll mode, reason
  code
- `resource`: before and after values plus visibility
- `effect`: applied, removed, or superseded state plus duration shape
- `recovery`: resulting resource and effect deltas
- `cadence`: committed record kinds and selected snapshot fields

### 8.4 Example execution model

Epic 9 should add a shared Vitest harness that:

- loads the target module through real module loading code
- constructs real existing services for the chosen primitive
- executes each example against those real services
- reports failures in terms of example file location and asserted fields

This intentionally reuses the existing platform seams rather than introducing a
second fake execution model for authors.

## 9. Sample Module Patterns

### 9.1 Minimal smoke pack stays minimal

`systems/example-fantasy/0.2.0/` should remain the minimum smoke pack.

Its role is to prove the smallest supported module contract and to stay stable as
fixture input for loader and subsystem tests.

### 9.2 Add one richer non-D&D reference pack

Epic 9 should add one separate richer reference pack whose purpose is to
demonstrate practical authoring patterns with existing primitives.

The reference pack should exercise:

- multiple resources, including fixed and pointer-backed maxima
- mixed effect visibilities
- all supported effect duration kinds
- recoveries linked to cadence rest kinds
- all four resolution profile kinds
- cadence with more than one counter
- more than one action slot
- profile-linked initiative
- authoring-only `examples/` that cover the module end to end

This reference pack is not D&D content and should not require new runtime
mechanics to make sense.

### 9.3 Reference-pack authoring notes

The richer reference pack should include a short authoring README explaining:

- why each major file exists
- which ids are intentionally cross-linked
- which data is static module-authored content
- which state is projected at runtime
- where `derivedCache` is used only as a temporary current-platform seam

## 10. Implementation Slices

Epic 9 should be implemented in the following bounded slices:

1. shared validation and diagnostics plumbing
2. repo-local `npm run module:check -- ...` entrypoint backed by shared library
   code
3. stricter integrity checks for the shipped module contract
4. authoring-only `examples/` schema plus shared Vitest harness
5. one richer non-D&D reference pack and authoring README
6. documentation updates that explicitly call out contract drift and the current
   canonical runtime surface

## 11. Acceptance Criteria

Epic 9 is complete when all of the following are true:

- an author can run `npm run module:check -- <system-id>[@<version>]`
- the check command emits coherent aggregated diagnostics for invalid modules
- invalid cross-file module references fail before runtime play
- pointer-bearing authoring fields use one coherent safe validation rule
- authoring-only examples can execute against real existing primitives
- example kinds are limited to `character`, `resolution`, `resource`, `effect`,
  `recovery`, and `cadence`
- `derivedCache` seeding in examples is explicitly documented as a temporary
  current-platform seam, not a future guarantee
- the repo contains both:
  - a stable minimal smoke pack
  - one richer non-D&D reference pack
- writing a serious new system module becomes bounded module-data work rather
  than bootstrap or runtime surgery

## 12. Explicit Out-Of-Scope Reminder

Epic 9 must not silently become:

- D&D module implementation
- executable action authoring
- speculative runtime-mechanics expansion
- module generation tooling
- module-defined policy extensions
- a promise of a universal derived-value engine

The platform outcome of this epic is practical multi-system authoring support for
the mechanics that already exist.
