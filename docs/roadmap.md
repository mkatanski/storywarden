# Roadmap

## Current Phase

The platform-readiness epics are complete on `main`.

The repo has moved from:

- `build the generic platform`

to:

- `build the first real D&D system module`

## Next Major Goal

Create the first playable D&D module under:

- `systems/dnd5e-basic/1.0.0/`

This should be treated as the next major product milestone for the repo.

## Completed Phase 1 Platform/Runtime Work

These Phase 1 epics are already complete on `main`:

- `Platform capability model`
- `Rules and compendium foundation`
- `Derived values and progression`
- `Inventory, powers, and creatures runtime support`

## Immediate Next Steps

### 1. Lock The First Playable Slice

Decide the exact initial scope:

- which classes
- which species
- which backgrounds
- which spells
- which monsters
- which items
- what starter adventure content

### 2. Scaffold The Module

Create:

- `module.yaml`
- `schema/character.yaml`
- `schema/resources.yaml`
- `schema/effects.yaml`
- `resolution/profiles.yaml`
- `cadence/definitions.yaml`
- `narrative/definitions.yaml`
- prompt fragments for at least English and Polish

### 3. Author The Starter Play Slice

The first cut should be intentionally narrow but fully playable:

- starter characters
- starter monsters
- starter items
- starter spells
- starter encounter/adventure slice

### 4. Validate End To End

Use:

- `npm run module:check -- dnd5e-basic@1.0.0`
- targeted module examples
- local end-to-end sessions through the live GM runtime
- live-play proof scenarios for the supported slice

## After The First D&D Module

Once the first playable D&D module exists, the next likely work is:

### 1. Starter Play Validation

- run full local sessions
- verify combat, rests, spells, recovery, and narrative influence in practice

### 2. Content Expansion

- more monsters
- more spells
- more items
- more classes/species/backgrounds
- more edge-case coverage

### 3. Broader D&D Runtime Semantics

- spellbooks and known-spell classes
- attunement, charges, and containers
- richer loot/economy handling

### 4. UX And Audit Polish

- improve command ergonomics
- improve audit readability
- improve character and module authoring workflows

### 5. Docs Refresh

- document actual D&D module scope
- document current limits
- document recommended module-authoring patterns learned from real use

## Deferred

Still deferred unless real usage pressure changes the priority:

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
