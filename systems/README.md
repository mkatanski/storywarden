# System Modules

## Purpose

System modules define game-specific rules, prompts, and schemas without changing the core runtime.

Each campaign pins exactly one system module version.

## Layout

Expected structure:

```text
systems/<system-id>/<version>/
  module.yaml
  schema/
  rules/
  prompts/
```

Example:

```text
systems/example-fantasy/0.2.0/
```

## V1 Contract

In `v1`, system modules are declarative and file-backed.

They may contain:

- manifest metadata in `module.yaml`
- schema files
- optional `capabilities.families` declarations for the approved capability families
- optional starter templates in `templates/characters/` for character imports
- optional `resolution/` (check profiles), `cadence/` (combat and time), and `narrative/` definitions
- rule files
- locale-aware prompt fragments
- authoring-only `examples/` validated by `npm run module:check -- ...`

They may not contain:

- arbitrary executable plugin code
- direct runtime mutations outside the core app
- executable `actions/*.yaml`

`examples/` are not part of the runtime manifest contract and are ignored by normal runtime boot.
`templates/characters/` remain starter character imports, separate from any future runtime entity instantiation or entity blueprint system.

## Links From Rules And Compendium Records

Rule files and compendium records link to other content in two lists:

- `linkedRules` holds only `rules_section` refs (`kind: rules_section`), and each `id` must name a rule declared in the same module.
- Links to any other kind, for example a class that grants a feature, go in `relationships`. Each edge uses a relationship kind declared in the compendium definitions.

`npm run module:check` reports an error for a `linkedRules` entry of any other kind, and for one that names a rule the module does not declare. The same check applies to rules and to compendium records.

## Prompt Locales

Prompt resolution uses:

1. campaign override
2. module locale fragment
3. module default locale fragment

Example:

- `prompts/en/gm_contract.md`
- `prompts/pl/gm_contract.md`

## What The Core App Owns

The core app owns:

- persistence
- deterministic tools
- the AI runtime the GM runs on
- policy loading
- context packet assembly
- audit/event logging

The system module owns:

- game-specific rules text
- system schemas
- bundled starter templates
- optional narrative kind vocabularies
- prompt defaults

## Adding A New System

Minimum path:

1. create `systems/<system-id>/<version>/`
2. add `module.yaml`
3. add required schema files
4. add at least one locale worth of prompt fragments
5. add rule files
6. add optional `resolution/`, `cadence/`, and `narrative/` definitions as needed
7. add authoring-only `examples/` that cover the shipped primitives you want to document
8. run `npm run module:check -- <system-id>[@<version>]`
9. add tests for loading and any new rules semantics

Keep the distinction between the minimal smoke pack (`systems/example-fantasy/0.2.0/`) and the richer reference pack (`systems/reference-adventure/0.1.0/`) clear. The smoke pack should stay small; the reference pack should demonstrate practical authoring patterns without introducing new runtime concepts.

## Bundled Modules

- `example-fantasy/0.2.0/`: the minimal smoke pack
- `reference-adventure/0.1.0/`: the reference pack for authoring patterns, with authoring-only `examples/`
- `dnd5e-basic/1.0.0/`: the first real D&D module, a focused SRD-backed slice: Fighter and Cleric at levels 1-3, a bounded set of species and backgrounds, starter equipment, selected spells and starter monsters. It is not a complete D&D game; its `README.md` lists what it supports and what it defers.

The next step for `dnd5e-basic` is live-play proof through the GM runtime, then more content on the same capability families.

## Licenses

- `example-fantasy/` and `reference-adventure/` are under the code license of the repository, the PolyForm Shield License 1.0.0 in the root `LICENSE`.
- `dnd5e-basic/` includes material from the SRD 5.2.1 and is under the Creative Commons Attribution 4.0 International License (CC-BY-4.0), not under the code license. Its version folder holds the license's legal code in `LICENSE`, and its `README.md` starts with the attribution statement the SRD 5.2.1 asks for.

A module that includes material under another license keeps that license and the notice it asks for in its version folder, `systems/<system-id>/<version>/`, next to `module.yaml`. The version folder is the module: a campaign pins it, `npm run module:check` checks it, and the Claude Desktop extension ships it without its `examples/`, so a license there travels with every copy.
