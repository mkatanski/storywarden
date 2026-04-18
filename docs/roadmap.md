# Roadmap

## Next Major Goal

Build the first real D&D system module.

Suggested target:

- `systems/dnd5e-basic/1.0.0/`

## Recommended Order

### 1. D&D Module Skeleton

- `module.yaml`
- `schema/character.yaml`
- `schema/resources.yaml`
- `schema/effects.yaml`
- English and Polish prompt fragments

### 2. Core D&D Mechanics

- abilities and modifiers
- proficiency
- checks and saves
- passive scores
- advantage/disadvantage
- initiative, attacks, damage, HP
- rests

### 3. Character Layer

- structured sheets
- classes
- species
- backgrounds
- equipment
- spell slots and a limited spell set

### 4. Content Layer

- starter monsters
- starter items
- starter adventure content

### 5. Higher-Fidelity Audit

- emit non-public GM mechanics intentionally
- explain-turn style audit detail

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
