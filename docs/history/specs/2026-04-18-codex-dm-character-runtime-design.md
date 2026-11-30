# Codex DM Character Runtime Design

Date: 2026-04-18
Status: Draft approved in conversation, written for review

## 1. Summary

This spec defines `Epic 1: Character Runtime And Sheet Model`.

The goal is to give `codex-dm` a rich, system-agnostic character runtime that can support serious tabletop play without hardcoding D&D into the application core. The approved direction is:

- `SQLite` remains the canonical runtime store
- the core app owns only a minimal stable character envelope
- the active system module owns the full character sheet shape
- human-authored files use `YAML`
- prompt prose uses `Markdown`
- machine/runtime payloads may use `JSON` where appropriate
- character creation is prompt-assisted but validated step by step
- reusable library characters are separate from campaign-bound runtime instances

This epic is a platform design, not a D&D content design.

## 2. Goals

### Primary goals

- Support rich character sheets without leaking system-specific assumptions into the core.
- Keep the full character sheet owned by the active system module.
- Support both reusable character templates and campaign-bound playable characters.
- Allow AI-assisted character creation for both mechanical and narrative content.
- Allow direct human editing through `YAML` without making files the live runtime source of truth.
- Make all runtime mutations deterministic, fully validated, and atomically committed.

### Non-goals

- Implementing D&D classes, species, spells, or monsters
- Building the full generic resolution engine from later epics
- Designing the final combat model
- Replacing `SQLite` with file-first persistence
- Supporting live shared character state across multiple campaigns
- Supporting automatic file watching in `v1`

## 3. Core Decisions

### 3.1 Shared core stays minimal

The platform should own only a small stable envelope around each runtime character. The envelope should support cross-system bookkeeping and app behavior, but not embed system rules.

The envelope should include:

- `id`
- `campaignId`
- `systemModuleId`
- `systemModuleVersion`
- `kind`
- `sheetVersion`
- `sourceLibraryId` when relevant
- `moduleSheet`
- `derivedCache`
- timestamps / bookkeeping fields

The envelope must not grow into a universal RPG schema.

### 3.2 The module sheet is canonical character content

The full character sheet should be stored as one validated module-owned document.

The platform should not split it into many app-defined tables or fields. Instead:

- `moduleSheet` is one canonical structured document
- it is validated against the active module schema
- the core app treats it as module-owned content

### 3.3 `SQLite` is canonical at runtime

The runtime source of truth is `SQLite`, not YAML files.

This is required for:

- atomic updates
- consistent tool-driven mutations
- event logging
- checkpoints and recovery
- future multi-step mechanical workflows

### 3.4 YAML is for human authoring and import/export

The approved storage convention is:

- `YAML` for human-authored files
- `Markdown` for prompts and authored prose
- `JSON` for machine/runtime payloads where convenient
- `SQLite` for canonical runtime state

So the system does not use JSON instead of YAML for authored files, but it also does not attempt to make YAML the live transactional store.

### 3.5 Validation is whole-document and atomic

Every character mutation should:

1. produce a full candidate sheet
2. validate the full document
3. recompute derived values
4. commit atomically or fail completely

Partial patch acceptance is out of scope.

### 3.6 Derived values are reproducible, not canonical

Derived values should be computed on demand, with an optional persisted cache for read performance.

Source sheet state remains authoritative. The cache must always be safely discardable and reproducible.

## 4. Character Data Model

### 4.1 Runtime character record

The runtime should treat a playable character as a campaign-bound record with:

- minimal stable envelope fields
- canonical `moduleSheet`
- optional `derivedCache`

Recommended envelope shape:

```ts
type RuntimeCharacter = {
  id: string;
  campaignId: string;
  systemModuleId: string;
  systemModuleVersion: string;
  kind: 'player' | 'companion' | 'npc' | 'other';
  sheetVersion: number;
  sourceLibraryId?: string;
  moduleSheet: Record<string, unknown>;
  derivedCache?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};
```

Equivalent final storage types may vary, but the envelope boundary should remain the same.

### 4.2 Recommended internal sheet shape

Even though the full sheet stays module-owned, modules should follow a recommended top-level structure:

- `identity`
- `narrative`
- `mechanics`
- `resources`

This keeps sheets understandable to humans and easier to reason about across systems without forcing field-level standardization.

Example:

```yaml
identity:
  name: Mira Rowan
  ancestry: Human
  age: 17

narrative:
  origin: Village herbalist's apprentice
  backstory: >
    Mira learned old woodland remedies from her grandmother and left home
    after a blight spread through the valley.
  goals:
    - Cure the valley blight
  personality:
    - curious
    - stubborn

mechanics:
  abilities:
    str: 8
    dex: 14
    con: 12
    int: 10
    wis: 16
    cha: 13

resources:
  hit_points:
    current: 9
    max: 9
```

The exact fields remain module-defined.

## 5. Module Schema Contract

### 5.1 Schema format

Each system module should define its character schema in:

- `schema/character.yaml`

The schema format should be:

- `JSON Schema written in YAML`

This keeps authored files human-readable while relying on a standard validation model.

### 5.2 Field mappings

The engine still needs to know how to find selected cross-system fields without inferring them from arbitrary schemas.

So the module manifest should declare explicit field mappings, for example:

- display name path
- summary field paths
- important traits
- selected resource paths

These mappings should be declarative and explicit rather than inferred.

Recommended shape inside module metadata:

```yaml
character:
  schema: schema/character.yaml
  mappings:
    displayName: /identity/name
    summary:
      - /identity/ancestry
      - /narrative/origin
    primaryTraits:
      - /mechanics/abilities
    resourcePaths:
      hp: /resources/hit_points
```

`JSON Pointer`-style paths are the recommended mapping format.

## 6. Character Library And Campaign Instances

### 6.1 Two distinct concepts

The system should distinguish between:

- `library character`: reusable source/template
- `campaign instance`: actual playable runtime character

This matches real tabletop play better than one globally shared live character.

### 6.2 Library import model

The approved model is:

- a library character can be imported into a campaign
- import creates a new campaign-bound instance
- import is copy-once
- there is no live sync back to the library

Campaign play must stay stable even if the reusable template changes later.

### 6.3 Storage shape

Recommended file locations:

- reusable library YAML:
  - `characters/library/<system-module-id>/<template-id>.yaml`
- optional exported campaign instance YAML:
  - `campaigns/<campaign-id>/characters/<character-id>.yaml`

Recommended runtime storage:

- canonical campaign instances in `SQLite`
- optional index metadata for library items if needed later

The live runtime should not depend on the presence of exported YAML files.

## 7. Character Creation Model

### 7.1 Prompt-assisted creation

Character creation should be conversational and AI-assisted, not only a rigid form flow.

The app should support all three creation styles:

- user writes the character themselves
- user gives rough ideas and iterates with AI
- AI proposes options from scratch

### 7.2 Narrative and mechanical tracks

Character creation should run two tracks together:

- `narrative track`
- `mechanical track`

The narrative track includes things like:

- concept
- origin
- backstory
- goals
- personality
- appearance
- relationships

The mechanical track includes things like:

- allowed choices
- prerequisites
- resulting sheet mutations
- system-defined defaults

### 7.3 System-owned creation rules

The app should not hardcode character creation rules. Instead, the active system module should define them.

This lets the platform support different games without rewriting creation logic in the core.

### 7.4 Step-by-step validation

Even though the conversation is flexible, accepted mechanical choices should validate and commit incrementally.

Recommended behavior:

1. AI discusses an option with the user
2. user accepts a concrete choice
3. tool builds a candidate updated draft sheet
4. full-document validation runs
5. derived values are recomputed
6. the draft state commits or fails

Narrative content may remain more fluid, but it still lands inside the module-owned sheet.

## 8. Editing And Import Model

### 8.1 Two editing paths

Characters should be editable through:

- deterministic runtime tools
- direct YAML file editing

But these are not equally authoritative.

### 8.2 Source of truth

The approved source-of-truth rule is:

- `SQLite` is canonical
- YAML is import/export and human editing format

If a user edits YAML directly, runtime state changes only after an explicit reload/import.

### 8.3 Explicit reload

The approved import behavior is command-driven, not file-watch-driven.

Recommended examples:

- `/character export <id>`
- `/character reload <id>`
- `/character import <template-id>`

Direct file edits should never mutate runtime invisibly in `v1`.

### 8.4 Reload behavior

On explicit reload:

1. locate the target YAML
2. parse YAML
3. verify campaign/system compatibility
4. validate against the active module schema
5. recompute derived values
6. commit atomically or reject fully
7. append an event-log entry describing the reload

If validation fails, runtime state remains unchanged.

## 9. Failure Model

Character runtime operations must fail safely.

Examples:

- invalid YAML does not corrupt runtime state
- invalid tool mutations do not partially apply
- incompatible module versions are rejected
- importing a library character from the wrong system module is rejected
- stale derived caches do not affect source correctness

The player-facing response may still be conversational, but the runtime result must be deterministic and inspectable.

## 10. Testing Requirements

This epic should ship with tests covering at least:

- module character schema loading and validation
- runtime character envelope persistence
- whole-document validation on tool mutation
- derived cache recomputation
- copy-on-import isolation from library to campaign instance
- explicit reload success and failure paths
- campaign/system mismatch rejection
- prompt-assisted draft updates committing only after validation

## 11. Out Of Scope For Later Epics

This spec intentionally does not solve:

- generic check/save/attack resolution
- advantage/disadvantage mechanics
- passive scores
- combat turn sequencing
- full resource/effect engine
- D&D content authoring

Those are handled by later platform epics and by the eventual D&D module.

## 12. Result

When this epic is complete, `codex-dm` should be able to:

- create rich campaign-bound characters under any supported system module
- preserve reusable library templates separately from live campaign play
- let AI help invent both mechanics and backstory
- validate every accepted mechanical step deterministically
- allow safe human YAML editing without making files the live source of truth
- keep the runtime system-agnostic and ready for a serious D&D module later
