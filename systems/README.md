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
- optional `capabilities.families` declarations for the approved capability families; a module with `advancement_derived_actor_state` names a built-in provider in `capabilities.advancementDerivedActorState.provider`, which reads the module's own compendium records to compile a character's derived state and refuses a sheet that names a record the compendium lacks; the provider may also set the system's rules for a character's owned items and prepared powers, and compute an encounter entity's derived cache from its module state, its compendium record's data (`srd5e-basic/1.0.0/README.md` lists what `srd5e_v1` reads, the rules it sets and what it computes for a creature)
- optional starter templates in `templates/characters/` for character imports
- optional `resolution/` (check profiles, see "Resolution Profiles" below), `cadence/` (combat and time), and `narrative/` definitions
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

## Resolution Profiles

`resolution/profiles.yaml` declares the profiles that the GM's `resolve_check`, `resolve_save`, `resolve_attack` and `resolve_contest` tools name by `profileId`. A profile has an `id`, a `kind` (`check`, `save`, `attack` or `contest`) and the summed values its kind needs (`modifier` and an optional `passive`; an attack's `target`; a contest's `actorModifier`, `opponentModifier`, optional passives and `ties`). Each summed value is a list of `terms`: a `constant` with a `value`, or a number read from the actor's or the opponent's `module_sheet` or `derived_cache` at a JSON Pointer `path`.

A profile may declare `parameters`, so one profile covers a family of rolls. The GM gives each parameter a value in the tool's `profileArguments`, and each `{name}` placeholder in a term path, or in an attack's target path, reads the value of the parameter `name`. A placeholder is a whole path segment (`/saves/{ability}/total`, never `/saves/{ability}_total`):

```yaml
- id: saving_throw
  kind: save
  parameters:
    - name: ability
      kind: enum
      description: the ability of the saving throw
      values: [strength, dexterity, constitution, intelligence, wisdom, charisma]
  modifier:
    terms:
      - label: Saving throw total
        source: derived_cache
        scope: actor
        path: /saves/{ability}/total
```

- A parameter has a `name` of lowercase letters, digits and `_`, a `kind`, and an optional `description` the GM reads.
- `kind: enum` takes one of its `values`. `kind: id` takes any id of letters, digits, `_` and `-`, such as an item's, that the paths then look up; it suits values no module can list, such as the weapons a character owns.
- Module loading, and so `npm run module:check`, rejects a placeholder that names no declared parameter, a malformed placeholder or one that is not a whole path segment, a parameter that no path uses, and a parameter or value declared twice.
- A resolve tool refuses a request without an argument for each parameter, with an argument the profile has no parameter for, or with a value its parameter does not take, and names what the profile takes. A result records the arguments it was resolved with.
- The GM's standing instructions list every profile of the campaign's module with its kind and parameters, so the GM knows which ids and arguments to pass.

## Prompt Locales

Prompt resolution uses:

1. campaign override
2. module locale fragment
3. module default locale fragment

Example:

- `prompts/en/gm_contract.md`
- `prompts/pl/gm_contract.md`

A locale names a folder under `prompts/`, so `defaultLocale` and each of `supportedLocales` are at least two letters, digits, `.`, `_` and `-`, starting with a letter or a digit (`en`, `pt-BR`). Module loading, and so `npm run module:check`, rejects any other. A campaign policy's `engine.locale` follows the same rule, and may name a locale the module does not list; its prompts then come from the module's default locale.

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
- `srd5e-basic/1.0.0/`: the first real 5e module, a focused SRD-backed slice: Fighter and Cleric at levels 1-3, a bounded set of species and backgrounds, starter equipment, selected spells and starter monsters. It is not a complete 5e game; its `README.md` lists what it supports and what it defers.

The next step for `srd5e-basic` is live-play proof through the GM runtime, then more content on the same capability families.

## Licenses

- `example-fantasy/` and `reference-adventure/` are under the code license of the repository, the PolyForm Shield License 1.0.0 in the root `LICENSE`.
- `srd5e-basic/` includes material from the SRD 5.2.1 and is under the Creative Commons Attribution 4.0 International License (CC-BY-4.0), not under the code license. Its version folder holds the license's legal code in `LICENSE`, and its `README.md` starts with the attribution statement the SRD 5.2.1 asks for.

A module that includes material under another license keeps that license and the notice it asks for in its version folder, `systems/<system-id>/<version>/`, next to `module.yaml`. The version folder is the module: a campaign pins it, `npm run module:check` checks it, and the Claude Desktop extension ships it without its `examples/`, so a license there travels with every copy.
