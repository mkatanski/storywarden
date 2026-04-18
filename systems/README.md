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
- rule files
- locale-aware prompt fragments

They may not contain:

- arbitrary executable plugin code
- direct runtime mutations outside the core app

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
- Codex runtime setup
- policy loading
- context packet assembly
- audit/event logging

The system module owns:

- game-specific rules text
- system schemas
- prompt defaults

## Adding A New System

Minimum path:

1. create `systems/<system-id>/<version>/`
2. add `module.yaml`
3. add required schema files
4. add at least one locale worth of prompt fragments
5. add rule files
6. add tests for loading and any new rules semantics

## Next Planned System

The next major system expected for this repo is a D&D module, likely under something like:

- `systems/dnd5e-basic/1.0.0/`
