# Roadmap

## Next Major Goal

Make the platform fully ready for a rules-heavy D&D-grade system before authoring the D&D system module itself.

The source of truth for that sequencing is:

- `docs/platform-readiness-epics.md`

## After Platform Readiness

Once the platform-readiness epics are complete, build the first real D&D system module.

Suggested target:

- `systems/dnd5e-basic/1.0.0/`

Recommended order after the platform is ready:

### 1. D&D Module Skeleton

- `module.yaml`
- `schema/character.yaml`
- `schema/resources.yaml`
- `schema/effects.yaml`
- English and Polish prompt fragments

### 2. Core D&D Module Data

- classes
- species
- backgrounds
- equipment
- spells
- monsters

### 3. Starter Play Slice

- starter characters
- starter monsters
- starter items
- starter adventure content

## Deferred

- vector retrieval
- hybrid/plugin system module execution
- cloud sync or multi-user clients
- multiple simultaneous storyteller agents

## Potential Future Repo Skills

Only add custom skills after repeated patterns emerge. Best candidates:

- add a new system module
- add a deterministic tool end-to-end
- change a policy field across schema, loader, bootstrap, and tests
- change prompt resolution safely
