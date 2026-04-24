# First dnd5e-basic Module Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `systems/dnd5e-basic/1.0.0/` as the focused level 1-3 SRD module slice approved in `docs/superpowers/specs/2026-04-24-first-dnd5e-basic-module-slice-design.md`.

**Architecture:** Keep this as declarative module authoring plus tests. Use existing module loading, compendium, derived-state, owned-collection, entity-instantiation, resolution, cadence, resources, effects, and examples contracts. Do not add a runtime campaign/adventure artifact shape; starter adventure framing lives only in authoring examples and proof checklist files.

**Tech Stack:** TypeScript, Vitest, YAML module data, JSON Schema, SQLite-backed runtime services through existing tests, SRD 5.2.1 markdown as content source.

---

## Source And Scope Constants

Use these local SRD files as authoritative source material:

- `/Users/michalkatanski/Downloads/SRD-5.2.1/02-character-creation.md`
- `/Users/michalkatanski/Downloads/SRD-5.2.1/03-classes/fighter.md`
- `/Users/michalkatanski/Downloads/SRD-5.2.1/03-classes/cleric.md`
- `/Users/michalkatanski/Downloads/SRD-5.2.1/04-character-origins.md`
- `/Users/michalkatanski/Downloads/SRD-5.2.1/05-feats.md`
- `/Users/michalkatanski/Downloads/SRD-5.2.1/06-equipment.md`
- `/Users/michalkatanski/Downloads/SRD-5.2.1/07-spells/*.md`
- `/Users/michalkatanski/Downloads/SRD-5.2.1/08-rules-glossary.md`
- `/Users/michalkatanski/Downloads/SRD-5.2.1/11-monsters/*.md`
- `/Users/michalkatanski/Downloads/SRD-5.2.1/12-animals/*.md`

Every shipped record uses `sourceId: srd_5_2_1`.

Supported record IDs:

- Classes: `fighter`, `cleric`
- Subclasses: `champion`, `life_domain`
- Backgrounds: `acolyte`, `criminal`, `sage`, `soldier`
- Species: `human`, `dwarf`, `halfling`, `orc`
- Feats: `alert`, `magic_initiate_cleric`, `magic_initiate_wizard`, `savage_attacker`, `skilled`, `defense`
- Cleric cantrips: `guidance`, `sacred_flame`, `thaumaturgy`, `light`, `resistance`, `spare_the_dying`
- Cleric level 1 spells: `bless`, `cure_wounds`, `guiding_bolt`, `shield_of_faith`, `healing_word`, `command`, `detect_magic`, `bane`
- Cleric level 2 spells: `aid`, `hold_person`, `lesser_restoration`, `prayer_of_healing`, `spiritual_weapon`, `zone_of_truth`
- Sage Wizard-origin appendix spells: `mage_hand`, `minor_illusion`, `prestidigitation`, `detect_magic`
- Creatures: `goblin_minion`, `goblin_warrior`, `goblin_boss`, `bandit`, `skeleton`, `zombie`, `wolf`, `giant_rat`
- Conditions: `blinded`, `charmed`, `frightened`, `grappled`, `incapacitated`, `invisible`, `paralyzed`, `poisoned`, `prone`, `restrained`, `unconscious`

Deferred IDs must not appear as selectable records or legal advancement targets:

- Classes: `rogue`, `wizard`, `druid`, `bard`, `barbarian`, `monk`, `paladin`, `ranger`, `sorcerer`, `warlock`
- Species: `dragonborn`, `elf`, `gnome`, `goliath`, `tiefling`
- Feat access: `magic_initiate_druid`

## File Structure

Create or modify these files:

- Create `tests/modules/dnd5e-basic-module.test.ts`: integration tests for the shipped module.
- Create `systems/dnd5e-basic/1.0.0/README.md`: module scope and source note.
- Create `systems/dnd5e-basic/1.0.0/module.yaml`: manifest, schemas, capabilities, prompts, compendium, rules, templates, examples.
- Create `systems/dnd5e-basic/1.0.0/capabilities/advancement-derived-state.yaml`: `dnd5e_srd_v1` provider config.
- Create `systems/dnd5e-basic/1.0.0/schema/character.yaml`: canonical level 1-3 character sheet schema.
- Create `systems/dnd5e-basic/1.0.0/schema/resources.yaml`: HP, hit dice, Fighter, Cleric, and spell-slot resources.
- Create `systems/dnd5e-basic/1.0.0/schema/effects.yaml`: supported condition and concentration/runtime effects.
- Create `systems/dnd5e-basic/1.0.0/creation/character.yaml`: prompt-assisted creation choices constrained to the supported slice.
- Create `systems/dnd5e-basic/1.0.0/compendium/definitions.yaml`: compendium kind and relationship declarations.
- Create `systems/dnd5e-basic/1.0.0/compendium/sources.yaml`: SRD source catalog.
- Create `systems/dnd5e-basic/1.0.0/compendium/recipes.yaml`: play bundle recipes.
- Create `systems/dnd5e-basic/1.0.0/compendium/schema/*.schema.yaml`: data schemas per compendium kind.
- Create `systems/dnd5e-basic/1.0.0/compendium/records/player-options.yaml`: class, subclass, background, species, feat, feature records.
- Create `systems/dnd5e-basic/1.0.0/compendium/records/spells.yaml`: supported spell records.
- Create `systems/dnd5e-basic/1.0.0/compendium/records/equipment.yaml`: supported item records.
- Create `systems/dnd5e-basic/1.0.0/compendium/records/creatures.yaml`: supported creature records.
- Create `systems/dnd5e-basic/1.0.0/compendium/records/conditions.yaml`: supported condition records.
- Create `systems/dnd5e-basic/1.0.0/rules/core-rules.yaml`: checks, saves, attacks, damage, rests, spellcasting, concentration, death saves.
- Create `systems/dnd5e-basic/1.0.0/rules/conditions.yaml`: supported condition rules text.
- Create `systems/dnd5e-basic/1.0.0/resolution/profiles.yaml`: checks, saves, weapon attacks, spell attacks, and spell save profiles needed by examples.
- Create `systems/dnd5e-basic/1.0.0/cadence/definitions.yaml`: encounter cadence definitions.
- Create `systems/dnd5e-basic/1.0.0/prompts/en/gm_contract.md`: D&D Basic GM contract.
- Create `systems/dnd5e-basic/1.0.0/prompts/en/gm_narration.md`: narration guidance.
- Create `systems/dnd5e-basic/1.0.0/prompts/en/rules_rulings.md`: rulings and scope guidance.
- Create `systems/dnd5e-basic/1.0.0/templates/characters/ironvale-fighter.yaml`: Fighter starter.
- Create `systems/dnd5e-basic/1.0.0/templates/characters/briarbridge-cleric.yaml`: Cleric starter.
- Create `systems/dnd5e-basic/1.0.0/examples/*.yaml`: authoring-only validation examples.
- Create `systems/dnd5e-basic/1.0.0/examples/the-shrine-below-briarbridge.md`: live-play proof checklist.

---

### Task 1: Add A Loading Test And Minimal Module Skeleton

**Files:**

- Create: `tests/modules/dnd5e-basic-module.test.ts`
- Create: `systems/dnd5e-basic/1.0.0/README.md`
- Create: `systems/dnd5e-basic/1.0.0/module.yaml`
- Create: `systems/dnd5e-basic/1.0.0/schema/character.yaml`
- Create: `systems/dnd5e-basic/1.0.0/schema/resources.yaml`
- Create: `systems/dnd5e-basic/1.0.0/schema/effects.yaml`
- Create: `systems/dnd5e-basic/1.0.0/creation/character.yaml`
- Create: `systems/dnd5e-basic/1.0.0/prompts/en/gm_contract.md`
- Create: `systems/dnd5e-basic/1.0.0/prompts/en/gm_narration.md`
- Create: `systems/dnd5e-basic/1.0.0/prompts/en/rules_rulings.md`

- [ ] **Step 1: Write the failing module-load test**

Add this initial test file:

```ts
import { describe, expect, it } from 'vitest';
import { loadSystemModule } from '../../src/modules/module-loader.js';

const moduleUrl = new URL('../../systems/dnd5e-basic/1.0.0/', import.meta.url);

describe('dnd5e-basic module', () => {
  it('loads the dnd5e-basic module skeleton', () => {
    const system = loadSystemModule(moduleUrl);

    expect(system.id).toBe('dnd5e-basic');
    expect(system.version).toBe('1.0.0');
    expect(system.displayName).toBe('D&D 5e Basic');
    expect(system.defaultLocale).toBe('en');
    expect(system.supportedLocales).toEqual(['en']);
    expect(system.promptsRoot).toContain('systems/dnd5e-basic/1.0.0/prompts');
  });
});
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts --no-file-parallelism
```

Expected: FAIL because `systems/dnd5e-basic/1.0.0/` does not exist.

- [ ] **Step 3: Add the minimal module skeleton**

Create `systems/dnd5e-basic/1.0.0/module.yaml`:

```yaml
id: dnd5e-basic
version: 1.0.0
displayName: D&D 5e Basic
engineVersion: 1
defaultLocale: en
supportedLocales:
  - en
schema:
  character: schema/character.yaml
  resources: schema/resources.yaml
  effects: schema/effects.yaml
character:
  creation: creation/character.yaml
  mappings:
    displayName: /identity/name
    summary:
      - /identity/className
      - /identity/species
      - /identity/background
    primaryTraits:
      - /mechanics/level
      - /mechanics/proficiencyBonus
rules: []
prompts:
  root: prompts
extensions:
  mode: declarative
```

Create `schema/character.yaml` with a strict but minimal accepted shape:

```yaml
type: object
required:
  - identity
  - mechanics
properties:
  identity:
    type: object
    required:
      - name
      - className
      - species
      - background
    properties:
      name:
        type: string
        minLength: 1
      className:
        type: string
        enum:
          - Fighter
          - Cleric
      subclassName:
        type: string
      species:
        type: string
        enum:
          - Human
          - Dwarf
          - Halfling
          - Orc
      background:
        type: string
        enum:
          - Acolyte
          - Criminal
          - Sage
          - Soldier
  mechanics:
    type: object
    required:
      - level
      - advancement
    properties:
      level:
        type: integer
        minimum: 1
        maximum: 3
      proficiencyBonus:
        type: integer
        minimum: 2
        maximum: 2
      advancement:
        type: object
        required:
          - tracks
        properties:
          tracks:
            type: array
        additionalProperties: true
    additionalProperties: true
  narrative:
    type: object
    additionalProperties: true
additionalProperties: false
```

Create `schema/resources.yaml`:

```yaml
resources: []
recoveries: []
```

Create `schema/effects.yaml`:

```yaml
effects: []
```

Create `creation/character.yaml`:

```yaml
type: prompt_assisted
steps:
  - id: class
    prompt: Choose Fighter or Cleric for this D&D Basic slice.
    target: /identity/className
    options:
      - id: fighter
        label: Fighter
        apply:
          - op: set
            path: /identity/className
            value: Fighter
      - id: cleric
        label: Cleric
        apply:
          - op: set
            path: /identity/className
            value: Cleric
```

Create prompt files with concise scope text. Each file must be non-empty.

- [ ] **Step 4: Run the focused test and verify it passes**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts --no-file-parallelism
```

Expected: PASS for the skeleton-load test.

- [ ] **Step 5: Commit**

```bash
git add tests/modules/dnd5e-basic-module.test.ts systems/dnd5e-basic/1.0.0
git commit -m "feat: scaffold dnd5e basic module"
```

---

### Task 2: Add Capability Declarations And Compendium Contract

**Files:**

- Modify: `tests/modules/dnd5e-basic-module.test.ts`
- Modify: `systems/dnd5e-basic/1.0.0/module.yaml`
- Create: `systems/dnd5e-basic/1.0.0/capabilities/advancement-derived-state.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/definitions.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/sources.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/recipes.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/schema/class.schema.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/schema/subclass.schema.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/schema/background.schema.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/schema/species.schema.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/schema/feat.schema.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/schema/feature.schema.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/schema/spell.schema.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/schema/item.schema.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/schema/creature.schema.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/schema/condition.schema.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/records/player-options.yaml`

- [ ] **Step 1: Add failing capability and compendium tests**

Append:

```ts
  it('declares all Phase 1 capability families and dnd5e provider config', () => {
    const system = loadSystemModule(moduleUrl);

    expect(system.capabilities).toEqual({
      families: [
        'rules_compendium_access',
        'advancement_derived_actor_state',
        'owned_runtime_collections',
        'entity_instantiation'
      ],
      advancementDerivedActorState: {
        provider: 'dnd5e_srd_v1',
        config: 'capabilities/advancement-derived-state.yaml'
      }
    });
    expect(system.advancementDerivedActorState?.config).toEqual({
      canonicalAdvancementPath: '/mechanics/advancement',
      lookupRoles: {
        classTrackSource: 'required',
        subclassOptionSource: 'optional',
        breakpointResolution: 'required',
        progressionScaling: 'required',
        grantedFeatureResolution: 'required'
      },
      compatibility: {
        derivedCacheLayout: 'dnd5e_srd_v1'
      }
    });
  });

  it('declares the dnd5e-basic compendium kinds and recipes', () => {
    const system = loadSystemModule(moduleUrl);

    expect(system.compendium?.definitions.kinds.map((kind) => kind.id).sort()).toEqual([
      'background',
      'class',
      'condition',
      'creature',
      'feat',
      'feature',
      'item',
      'species',
      'spell',
      'subclass'
    ]);
    expect(system.compendium?.recipes.map((recipe) => recipe.id).sort()).toEqual([
      'attack',
      'creature_lookup',
      'feature_use',
      'rest_or_recovery',
      'spell_use',
      'starter_class_reference'
    ]);
  });
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts --no-file-parallelism
```

Expected: FAIL because capabilities and compendium files are absent.

- [ ] **Step 3: Add manifest capabilities and compendium declarations**

Add to `module.yaml`:

```yaml
capabilities:
  families:
    - rules_compendium_access
    - advancement_derived_actor_state
    - owned_runtime_collections
    - entity_instantiation
  advancementDerivedActorState:
    provider: dnd5e_srd_v1
    config: capabilities/advancement-derived-state.yaml
compendium:
  definitions: compendium/definitions.yaml
  sources: compendium/sources.yaml
  records:
    - compendium/records/player-options.yaml
  recipes: compendium/recipes.yaml
```

Create `capabilities/advancement-derived-state.yaml`:

```yaml
canonicalAdvancementPath: /mechanics/advancement
lookupRoles:
  classTrackSource: required
  subclassOptionSource: optional
  breakpointResolution: required
  progressionScaling: required
  grantedFeatureResolution: required
compatibility:
  derivedCacheLayout: dnd5e_srd_v1
```

Create `compendium/sources.yaml`:

```yaml
sources:
  - id: srd_5_2_1
    title: SRD 5.2.1
    locator: SRD-5.2.1/
```

Create `compendium/records/player-options.yaml` with a single seed record so the compendium validates:

```yaml
records:
  - kind: class
    id: fighter
    name: Fighter
    aliases: []
    summary: Martial expert using weapons, armor, stamina, and tactical training.
    text: Source text is normalized from the SRD Fighter class.
    tags:
      - martial
    facets:
      - key: role
        type: string
        value: martial
    linkedRules: []
    relationships: []
    source:
      - sourceId: srd_5_2_1
        citation: SRD 5.2.1
        locator: 03-classes/fighter.md
    data:
      hitDie: d10
      primaryAbility:
        - Strength
        - Dexterity
      supportedLevels:
        min: 1
        max: 3
```

Create all schemas with strict shape. For `class.schema.yaml`:

```yaml
type: object
required:
  - hitDie
  - primaryAbility
  - supportedLevels
properties:
  hitDie:
    type: string
    enum:
      - d8
      - d10
  primaryAbility:
    type: array
    items:
      type: string
    minItems: 1
  supportedLevels:
    type: object
    required:
      - min
      - max
    properties:
      min:
        type: integer
        minimum: 1
      max:
        type: integer
        maximum: 3
    additionalProperties: false
additionalProperties: true
```

For the other schema files, use `type: object` with `additionalProperties: true` initially. Tighten each schema in the content task where records are added.

Create `compendium/definitions.yaml` with kinds and relationship kinds:

```yaml
kinds:
  - id: class
    dataSchema: schema/class.schema.yaml
    filterableFacetKeys:
      - role
    relationshipKinds:
      - grants_feature
      - offers_subclass
      - offers_spell
  - id: subclass
    dataSchema: schema/subclass.schema.yaml
    filterableFacetKeys:
      - class
    relationshipKinds:
      - grants_feature
  - id: background
    dataSchema: schema/background.schema.yaml
    filterableFacetKeys:
      - originType
    relationshipKinds:
      - grants_feat
      - grants_item
      - offers_spell
  - id: species
    dataSchema: schema/species.schema.yaml
    filterableFacetKeys:
      - size
    relationshipKinds:
      - grants_feature
  - id: feat
    dataSchema: schema/feat.schema.yaml
    filterableFacetKeys:
      - featType
    relationshipKinds:
      - offers_spell
  - id: feature
    dataSchema: schema/feature.schema.yaml
    filterableFacetKeys:
      - level
      - source
    relationshipKinds:
      - references_condition
  - id: spell
    dataSchema: schema/spell.schema.yaml
    filterableFacetKeys:
      - level
      - school
      - sourceList
    relationshipKinds:
      - available_to
      - references_condition
  - id: item
    dataSchema: schema/item.schema.yaml
    filterableFacetKeys:
      - itemType
      - category
    relationshipKinds: []
  - id: creature
    dataSchema: schema/creature.schema.yaml
    filterableFacetKeys:
      - challengeRating
      - creatureType
    relationshipKinds:
      - references_condition
  - id: condition
    dataSchema: schema/condition.schema.yaml
    filterableFacetKeys:
      - runtimeEffect
    relationshipKinds: []
relationshipKinds:
  - id: grants_feature
    sourceKinds:
      - class
      - subclass
      - species
    targetKinds:
      - feature
  - id: offers_subclass
    sourceKinds:
      - class
    targetKinds:
      - subclass
  - id: grants_feat
    sourceKinds:
      - background
    targetKinds:
      - feat
  - id: grants_item
    sourceKinds:
      - background
    targetKinds:
      - item
  - id: offers_spell
    sourceKinds:
      - class
      - background
      - feat
    targetKinds:
      - spell
  - id: available_to
    sourceKinds:
      - spell
    targetKinds:
      - class
      - background
      - feat
  - id: references_condition
    sourceKinds:
      - feature
      - spell
      - creature
    targetKinds:
      - condition
```

Create `compendium/recipes.yaml`:

```yaml
recipes:
  - id: starter_class_reference
    seedKinds:
      - class
    includeDirectLinkedRules: true
    relationshipKinds:
      - grants_feature
      - offers_subclass
      - offers_spell
      - available_to
    allowFollowupHop: true
    maxRecords: 30
    maxRulesSections: 12
    maxRelationships: 60
  - id: spell_use
    seedKinds:
      - spell
    includeDirectLinkedRules: true
    relationshipKinds:
      - available_to
      - references_condition
    allowFollowupHop: true
    maxRecords: 12
    maxRulesSections: 8
    maxRelationships: 20
  - id: feature_use
    seedKinds:
      - feature
    includeDirectLinkedRules: true
    relationshipKinds:
      - references_condition
    allowFollowupHop: false
    maxRecords: 8
    maxRulesSections: 8
    maxRelationships: 12
  - id: attack
    seedKinds:
      - item
      - creature
    includeDirectLinkedRules: true
    relationshipKinds:
      - references_condition
    allowFollowupHop: false
    maxRecords: 8
    maxRulesSections: 8
    maxRelationships: 12
  - id: rest_or_recovery
    seedKinds:
      - feature
      - condition
    includeDirectLinkedRules: true
    relationshipKinds: []
    allowFollowupHop: false
    maxRecords: 8
    maxRulesSections: 8
    maxRelationships: 8
  - id: creature_lookup
    seedKinds:
      - creature
    includeDirectLinkedRules: true
    relationshipKinds:
      - references_condition
    allowFollowupHop: true
    maxRecords: 10
    maxRulesSections: 8
    maxRelationships: 20
```

- [ ] **Step 4: Run tests and module validation**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts --no-file-parallelism
npm run module:check -- dnd5e-basic@1.0.0
```

Expected: both PASS.

- [ ] **Step 5: Commit**

```bash
git add tests/modules/dnd5e-basic-module.test.ts systems/dnd5e-basic/1.0.0
git commit -m "feat: declare dnd5e basic module capabilities"
```

---

### Task 3: Add Core Rules And Condition Records

**Files:**

- Modify: `tests/modules/dnd5e-basic-module.test.ts`
- Modify: `systems/dnd5e-basic/1.0.0/module.yaml`
- Create: `systems/dnd5e-basic/1.0.0/rules/core-rules.yaml`
- Create: `systems/dnd5e-basic/1.0.0/rules/conditions.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/records/conditions.yaml`
- Modify: `systems/dnd5e-basic/1.0.0/compendium/schema/condition.schema.yaml`

- [ ] **Step 1: Add failing tests for rules and conditions**

Append:

```ts
  it('ships required dnd5e rules sections and condition records', () => {
    const system = loadSystemModule(moduleUrl);

    expect(system.rules.map((rule) => rule.id).sort()).toEqual([
      'attack_and_damage',
      'checks_and_saves',
      'conditions',
      'death_saves',
      'encounter_flow',
      'rest_and_recovery',
      'spellcasting_and_concentration'
    ]);
    expect(
      system.rules.every((rule) =>
        rule.source.some((source) => source.sourceId === 'srd_5_2_1')
      )
    ).toBe(true);

    const conditions = system.compendium?.records
      .filter((record) => record.kind === 'condition')
      .map((record) => record.id)
      .sort();

    expect(conditions).toEqual([
      'blinded',
      'charmed',
      'frightened',
      'grappled',
      'incapacitated',
      'invisible',
      'paralyzed',
      'poisoned',
      'prone',
      'restrained',
      'unconscious'
    ]);
  });
```

- [ ] **Step 2: Run and verify failure**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts --no-file-parallelism
```

Expected: FAIL because rule and condition files are not declared.

- [ ] **Step 3: Add rules files and condition records**

Update `module.yaml`:

```yaml
rules:
  - rules/core-rules.yaml
  - rules/conditions.yaml
```

Update compendium records list:

```yaml
  records:
    - compendium/records/player-options.yaml
    - compendium/records/conditions.yaml
```

Create `rules/core-rules.yaml` with seven `rulesSection` documents using the existing rule schema. Each section must have:

- `id` from the test
- `title`
- one-paragraph `summary`
- SRD-derived `text`
- `sectionType`
- `tags`
- `source` with `sourceId: srd_5_2_1`

Use these SRD source anchors:

- `checks_and_saves`: `02-character-creation.md`, `08-rules-glossary.md` D20 Test and Saving Throw
- `encounter_flow`: `08-rules-glossary.md` Initiative and actions
- `attack_and_damage`: `08-rules-glossary.md` Attack Roll, Damage, Damage Roll
- `spellcasting_and_concentration`: `07-spells/00-overview.md`, `08-rules-glossary.md` Concentration
- `rest_and_recovery`: `08-rules-glossary.md` Short Rest and Long Rest
- `death_saves`: `08-rules-glossary.md` Death Saving Throw and Unconscious

Create `rules/conditions.yaml` with one `rules_section` id `conditions` summarizing supported condition lookup and linking to all condition records with relationships.

Create `compendium/schema/condition.schema.yaml`:

```yaml
type: object
required:
  - runtimeEffectId
properties:
  runtimeEffectId:
    type: string
    minLength: 1
  appliedMechanically:
    type: boolean
additionalProperties: false
```

Create `compendium/records/conditions.yaml` with the 11 supported condition records. Each record:

- `kind: condition`
- id from the approved list
- source locator `08-rules-glossary.md`
- facet `runtimeEffect` with value matching the record id
- `data.runtimeEffectId` matching the planned stable runtime effect id
- `data.appliedMechanically: false` until Task 8 effect definitions are added

- [ ] **Step 4: Run tests and module validation**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts --no-file-parallelism
npm run module:check -- dnd5e-basic@1.0.0
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add tests/modules/dnd5e-basic-module.test.ts systems/dnd5e-basic/1.0.0
git commit -m "feat: add dnd5e basic rules and conditions"
```

---

### Task 4: Add Player Option And Feature Records

**Files:**

- Modify: `tests/modules/dnd5e-basic-module.test.ts`
- Modify: `systems/dnd5e-basic/1.0.0/compendium/records/player-options.yaml`
- Modify: `systems/dnd5e-basic/1.0.0/compendium/schema/class.schema.yaml`
- Modify: `systems/dnd5e-basic/1.0.0/compendium/schema/subclass.schema.yaml`
- Modify: `systems/dnd5e-basic/1.0.0/compendium/schema/background.schema.yaml`
- Modify: `systems/dnd5e-basic/1.0.0/compendium/schema/species.schema.yaml`
- Modify: `systems/dnd5e-basic/1.0.0/compendium/schema/feat.schema.yaml`
- Modify: `systems/dnd5e-basic/1.0.0/compendium/schema/feature.schema.yaml`

- [ ] **Step 1: Add failing tests for exact player scope**

Append:

```ts
function idsByKind(kind: string) {
  return loadSystemModule(moduleUrl)
    .compendium?.records.filter((record) => record.kind === kind)
    .map((record) => record.id)
    .sort() ?? [];
}

  it('ships only the approved player option records', () => {
    expect(idsByKind('class')).toEqual(['cleric', 'fighter']);
    expect(idsByKind('subclass')).toEqual(['champion', 'life_domain']);
    expect(idsByKind('background')).toEqual(['acolyte', 'criminal', 'sage', 'soldier']);
    expect(idsByKind('species')).toEqual(['dwarf', 'halfling', 'human', 'orc']);
    expect(idsByKind('feat')).toEqual([
      'alert',
      'defense',
      'magic_initiate_cleric',
      'magic_initiate_wizard',
      'savage_attacker',
      'skilled'
    ]);
  });

  it('does not expose deferred player options as compendium records', () => {
    const forbiddenIds = new Set([
      'rogue',
      'wizard',
      'druid',
      'dragonborn',
      'elf',
      'gnome',
      'goliath',
      'tiefling',
      'magic_initiate_druid'
    ]);
    const leaked = loadSystemModule(moduleUrl).compendium?.records
      .map((record) => record.id)
      .filter((id) => forbiddenIds.has(id)) ?? [];

    expect(leaked).toEqual([]);
  });
```

- [ ] **Step 2: Run and verify failure**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts --no-file-parallelism
```

Expected: FAIL because most player records do not exist.

- [ ] **Step 3: Author exact player records**

In `player-options.yaml`, add:

- class records: `fighter`, `cleric`
- subclass records: `champion`, `life_domain`
- background records: `acolyte`, `criminal`, `sage`, `soldier`
- species records: `human`, `dwarf`, `halfling`, `orc`
- feat records: `alert`, `magic_initiate_cleric`, `magic_initiate_wizard`, `savage_attacker`, `skilled`, `defense`
- feature records for levels 1-3:
  - Fighter: `fighting_style`, `second_wind`, `weapon_mastery`, `action_surge`, `tactical_mind`, `fighter_subclass`
  - Champion: `improved_critical`, `remarkable_athlete`
  - Cleric: `cleric_spellcasting`, `divine_order`, `channel_divinity`, `divine_spark`, `turn_undead`, `cleric_subclass`
  - Life Domain: `disciple_of_life`, `life_domain_spells`, `preserve_life`
  - Species/background support: `human_resourceful`, `human_skillful`, `human_versatile_skilled`, `dwarven_resilience`, `dwarven_toughness`, `stonecunning`, `halfling_brave`, `halfling_luck`, `halfling_nimbleness`, `naturally_stealthy`, `orc_adrenaline_rush`, `orc_darkvision`, `orc_relentless_endurance`

Relationship requirements:

- `fighter` grants Fighter level 1-3 feature records.
- `fighter` offers `champion`.
- `cleric` grants Cleric level 1-3 feature records.
- `cleric` offers `life_domain`.
- `champion` grants `improved_critical` and `remarkable_athlete`.
- `life_domain` grants `disciple_of_life`, `life_domain_spells`, and `preserve_life`.
- `acolyte` grants `magic_initiate_cleric`.
- `criminal` grants `alert`.
- `sage` grants `magic_initiate_wizard`.
- `soldier` grants `savage_attacker`.
- `human` grants `human_resourceful`, `human_skillful`, and `human_versatile_skilled`.

Use SRD source locators:

- Fighter and Champion: `03-classes/fighter.md`
- Cleric and Life Domain: `03-classes/cleric.md`
- Backgrounds/species: `04-character-origins.md`
- Feats: `05-feats.md`

- [ ] **Step 4: Tighten player-option schemas**

Update schemas so obvious content mistakes fail:

- `feature.schema.yaml`: require `level`, `sourceType`, `sourceId`.
- `subclass.schema.yaml`: require `classId`, `selectionLevel`.
- `background.schema.yaml`: require `abilityScores`, `skillProficiencies`, `featId`.
- `species.schema.yaml`: require `size`, `speed`.
- `feat.schema.yaml`: require `featType`.

- [ ] **Step 5: Run tests and validation**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts --no-file-parallelism
npm run module:check -- dnd5e-basic@1.0.0
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add tests/modules/dnd5e-basic-module.test.ts systems/dnd5e-basic/1.0.0
git commit -m "feat: add dnd5e basic player options"
```

---

### Task 5: Add Supported Spell Records And Spell Access Boundaries

**Files:**

- Modify: `tests/modules/dnd5e-basic-module.test.ts`
- Modify: `systems/dnd5e-basic/1.0.0/module.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/records/spells.yaml`
- Modify: `systems/dnd5e-basic/1.0.0/compendium/records/player-options.yaml`
- Modify: `systems/dnd5e-basic/1.0.0/compendium/schema/spell.schema.yaml`

- [ ] **Step 1: Add failing tests for exact spell scope**

Append:

```ts
  it('ships the approved Cleric and Sage-origin spell records only', () => {
    expect(idsByKind('spell')).toEqual([
      'aid',
      'bane',
      'bless',
      'command',
      'cure_wounds',
      'detect_magic',
      'guidance',
      'guiding_bolt',
      'healing_word',
      'hold_person',
      'lesser_restoration',
      'light',
      'mage_hand',
      'minor_illusion',
      'prayer_of_healing',
      'prestidigitation',
      'resistance',
      'sacred_flame',
      'shield_of_faith',
      'spare_the_dying',
      'spiritual_weapon',
      'thaumaturgy',
      'zone_of_truth'
    ]);
  });

  it('keeps Sage Wizard-origin spells separate from Wizard class support', () => {
    const system = loadSystemModule(moduleUrl);
    const wizardOriginSpells = system.compendium?.records
      .filter((record) => record.kind === 'spell')
      .filter((record) =>
        record.facets.some(
          (facet) =>
            facet.key === 'sourceList' &&
            facet.type === 'string[]' &&
            facet.values.includes('wizard_origin_appendix')
        )
      )
      .map((record) => record.id)
      .sort();

    expect(wizardOriginSpells).toEqual([
      'detect_magic',
      'mage_hand',
      'minor_illusion',
      'prestidigitation'
    ]);
    expect(idsByKind('class')).not.toContain('wizard');
  });
```

- [ ] **Step 2: Run and verify failure**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts --no-file-parallelism
```

Expected: FAIL because spell records are not present.

- [ ] **Step 3: Add spell records**

Update `module.yaml` compendium records:

```yaml
    - compendium/records/spells.yaml
```

Create `compendium/schema/spell.schema.yaml`:

```yaml
type: object
required:
  - level
  - school
  - castingTime
  - range
  - components
  - duration
  - sourceLists
properties:
  level:
    type: integer
    minimum: 0
    maximum: 2
  school:
    type: string
    minLength: 1
  castingTime:
    type: string
    minLength: 1
  range:
    type: string
    minLength: 1
  components:
    type: array
    items:
      type: string
    minItems: 1
  duration:
    type: string
    minLength: 1
  sourceLists:
    type: array
    items:
      type: string
    minItems: 1
  concentration:
    type: boolean
  ritual:
    type: boolean
  requiresAttackRoll:
    type: boolean
  saveAbility:
    type: string
additionalProperties: false
```

Create one spell record per approved ID. Requirements:

- `level` facet for all records.
- `school` facet for all records.
- `sourceList` string array facet:
  - `cleric` for supported Cleric spells.
  - `wizard_origin_appendix` for `mage_hand`, `minor_illusion`, `prestidigitation`, and `detect_magic`.
- `detect_magic` has both `cleric` and `wizard_origin_appendix`.
- `linkedRules` includes `spellcasting_and_concentration` for all spells and `conditions` when a spell references a supported condition.
- source locator points to the exact spell file, for example `07-spells/spells-a-c.md` for `bless`, `bane`, `command`, `cure_wounds`.

Update `player-options.yaml` relationships:

- `cleric` `offers_spell` all Cleric spell records.
- `magic_initiate_cleric` `offers_spell` only Phase 1 Cleric spell records.
- `magic_initiate_wizard` `offers_spell` only `mage_hand`, `minor_illusion`, `prestidigitation`, `detect_magic`.
- Do not add `wizard` class records.

- [ ] **Step 4: Run tests and validation**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts --no-file-parallelism
npm run module:check -- dnd5e-basic@1.0.0
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add tests/modules/dnd5e-basic-module.test.ts systems/dnd5e-basic/1.0.0
git commit -m "feat: add dnd5e basic spell records"
```

---

### Task 6: Add Equipment And Creature Records

**Files:**

- Modify: `tests/modules/dnd5e-basic-module.test.ts`
- Modify: `systems/dnd5e-basic/1.0.0/module.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/records/equipment.yaml`
- Create: `systems/dnd5e-basic/1.0.0/compendium/records/creatures.yaml`
- Modify: `systems/dnd5e-basic/1.0.0/compendium/schema/item.schema.yaml`
- Modify: `systems/dnd5e-basic/1.0.0/compendium/schema/creature.schema.yaml`

- [ ] **Step 1: Add failing tests for exact equipment and creatures**

Append:

```ts
  it('ships the approved creature records only', () => {
    expect(idsByKind('creature')).toEqual([
      'bandit',
      'giant_rat',
      'goblin_boss',
      'goblin_minion',
      'goblin_warrior',
      'skeleton',
      'wolf',
      'zombie'
    ]);
  });

  it('ships required starter equipment records', () => {
    const items = new Set(idsByKind('item'));

    for (const id of [
      'chain_mail',
      'greatsword',
      'flail',
      'javelin',
      'dungeoneers_pack',
      'studded_leather_armor',
      'scimitar',
      'shortsword',
      'longbow',
      'arrows',
      'quiver',
      'chain_shirt',
      'shield',
      'mace',
      'holy_symbol',
      'priests_pack',
      'dagger',
      'thieves_tools',
      'crowbar',
      'quarterstaff',
      'spear',
      'shortbow',
      'healers_kit',
      'potion_of_healing',
      'torch',
      'rope',
      'rations',
      'waterskin',
      'backpack'
    ]) {
      expect(items.has(id), id).toBe(true);
    }
  });
```

- [ ] **Step 2: Run and verify failure**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts --no-file-parallelism
```

Expected: FAIL because equipment and creature files are not present.

- [ ] **Step 3: Add equipment records**

Update `module.yaml` compendium records with:

```yaml
    - compendium/records/equipment.yaml
    - compendium/records/creatures.yaml
```

Create `item.schema.yaml` requiring:

- `itemType`
- `category`
- optional `damage`
- optional `armorClass`
- optional `quantityUnit`
- optional `equipSlot`
- optional `consumable`

Create item records for every ID in the test plus package containers:

- Fighter package A: `chain_mail`, `greatsword`, `flail`, `javelin`, `dungeoneers_pack`
- Fighter package B: `studded_leather_armor`, `scimitar`, `shortsword`, `longbow`, `arrows`, `quiver`, `dungeoneers_pack`
- Cleric package A: `chain_shirt`, `shield`, `mace`, `holy_symbol`, `priests_pack`
- Background gear: `calligraphers_supplies`, `book_prayer`, `parchment`, `robe`, `dagger`, `thieves_tools`, `crowbar`, `pouch`, `travelers_clothes`, `quarterstaff`, `book_history`, `spear`, `shortbow`, `gaming_set`, `hunters_kit`
- Practical gear: `healers_kit`, `potion_of_healing`, `torch`, `rope`, `rations`, `waterskin`, `backpack`

Use `06-equipment.md` as locator for equipment records except `hunters_kit`, which is sourced from the Soldier origin equipment in `04-character-origins.md`.

- [ ] **Step 4: Add creature records**

Create `creature.schema.yaml` requiring:

- `size`
- `creatureType`
- `alignment`
- `armorClass`
- `hitPoints`
- `speed`
- `challengeRating`
- `proficiencyBonus`
- `abilities`
- `actions`

Create creature records from the SRD markdown:

- `bandit`: `11-monsters/monsters-a-c.md`
- `goblin_minion`, `goblin_warrior`, `goblin_boss`: `11-monsters/monsters-d-g.md`
- `skeleton`, `zombie`: `11-monsters/monsters-s-z.md`
- `wolf`: `12-animals/animals-s-z.md`
- `giant_rat`: `12-animals/animals-d-g.md`

Each creature must include:

- exact AC, HP, Speed, ability modifiers, senses, languages, CR, PB
- actions as structured summaries in `data.actions`
- `challengeRating` facet as number using `0.125` for CR 1/8 and `0.25` for CR 1/4
- `creatureType` facet
- `references_condition` relationships for Prone or other supported conditions referenced by actions/traits

- [ ] **Step 5: Run tests and validation**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts --no-file-parallelism
npm run module:check -- dnd5e-basic@1.0.0
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add tests/modules/dnd5e-basic-module.test.ts systems/dnd5e-basic/1.0.0
git commit -m "feat: add dnd5e basic equipment and creatures"
```

---

### Task 7: Add Character Creation, Schema Details, And Starter Templates

**Files:**

- Modify: `tests/modules/dnd5e-basic-module.test.ts`
- Modify: `systems/dnd5e-basic/1.0.0/module.yaml`
- Modify: `systems/dnd5e-basic/1.0.0/schema/character.yaml`
- Modify: `systems/dnd5e-basic/1.0.0/creation/character.yaml`
- Create: `systems/dnd5e-basic/1.0.0/templates/characters/ironvale-fighter.yaml`
- Create: `systems/dnd5e-basic/1.0.0/templates/characters/briarbridge-cleric.yaml`

- [ ] **Step 1: Add failing tests for templates and schema boundaries**

Add imports:

```ts
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { createCharacterSchemaValidator } from '../../src/characters/schema-validator.js';
```

Append:

```ts
  it('validates Fighter and Cleric starter templates and rejects deferred classes', () => {
    const system = loadSystemModule(moduleUrl);
    const validator = createCharacterSchemaValidator(system.character.schemaPath);
    const templatesRoot = system.templates?.charactersRoot;

    expect(templatesRoot).toBeDefined();

    for (const fileName of ['ironvale-fighter.yaml', 'briarbridge-cleric.yaml']) {
      const template = YAML.parse(
        fs.readFileSync(path.join(templatesRoot!, fileName), 'utf8')
      );
      expect(() => validator.validate(template)).not.toThrow();
    }

    expect(() =>
      validator.validate({
        identity: {
          name: 'Deferred Wizard',
          className: 'Wizard',
          species: 'Human',
          background: 'Sage'
        },
        mechanics: {
          level: 1,
          advancement: { tracks: [] }
        }
      })
    ).toThrowError(/Character sheet validation failed/i);
  });
```

- [ ] **Step 2: Run and verify failure**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts --no-file-parallelism
```

Expected: FAIL because templates are not declared or missing.

- [ ] **Step 3: Add template declaration and starter templates**

Add to `module.yaml`:

```yaml
templates:
  characters: templates/characters
```

Create `ironvale-fighter.yaml`:

```yaml
identity:
  name: Rowan Ironvale
  className: Fighter
  subclassName: Champion
  species: Human
  background: Soldier
mechanics:
  level: 3
  proficiencyBonus: 2
  advancement:
    tracks:
      - trackId: class_progression
        rank: 3
        selections:
          - kind: subclass
            id: champion
        breakpointIds: []
  abilities:
    strength: 17
    dexterity: 13
    constitution: 15
    intelligence: 8
    wisdom: 12
    charisma: 10
  equipped:
    armor: chain_mail
    shield: null
    weapons:
      - greatsword
  preparedSpells: []
narrative:
  origin: Veteran guard from the Briarbridge road patrol.
```

Create `briarbridge-cleric.yaml`:

```yaml
identity:
  name: Elian Voss
  className: Cleric
  subclassName: Life Domain
  species: Dwarf
  background: Acolyte
mechanics:
  level: 3
  proficiencyBonus: 2
  advancement:
    tracks:
      - trackId: class_progression
        rank: 3
        selections:
          - kind: subclass
            id: life_domain
        breakpointIds: []
  abilities:
    strength: 14
    dexterity: 8
    constitution: 14
    intelligence: 10
    wisdom: 17
    charisma: 12
  equipped:
    armor: chain_shirt
    shield: shield
    weapons:
      - mace
  preparedSpells:
    - bless
    - cure_wounds
    - guiding_bolt
    - shield_of_faith
    - aid
    - lesser_restoration
narrative:
  origin: Shrine keeper investigating the disturbance below Briarbridge.
```

- [ ] **Step 4: Tighten `schema/character.yaml`**

Add exact property validation for:

- `mechanics.abilities` six ability scores, integer 1-20
- `mechanics.equipped.armor`, `shield`, `weapons`
- `mechanics.preparedSpells`
- `identity.subclassName` allowed values: `Champion`, `Life Domain`

- [ ] **Step 5: Expand `creation/character.yaml`**

Add prompt-assisted steps for:

- class: Fighter or Cleric
- level: 1, 2, or 3
- subclass: Champion for Fighter level 3, Life Domain for Cleric level 3
- background: Acolyte, Criminal, Sage, Soldier
- species: Human, Dwarf, Halfling, Orc

- [ ] **Step 6: Run tests and validation**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts tests/characters/schema-validator.test.ts --no-file-parallelism
npm run module:check -- dnd5e-basic@1.0.0
```

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add tests/modules/dnd5e-basic-module.test.ts systems/dnd5e-basic/1.0.0
git commit -m "feat: add dnd5e basic character templates"
```

---

### Task 8: Add Resources, Effects, Resolution, And Cadence Definitions

**Files:**

- Modify: `tests/modules/dnd5e-basic-module.test.ts`
- Modify: `systems/dnd5e-basic/1.0.0/module.yaml`
- Modify: `systems/dnd5e-basic/1.0.0/schema/resources.yaml`
- Modify: `systems/dnd5e-basic/1.0.0/schema/effects.yaml`
- Create: `systems/dnd5e-basic/1.0.0/resolution/profiles.yaml`
- Create: `systems/dnd5e-basic/1.0.0/cadence/definitions.yaml`

- [ ] **Step 1: Add failing tests for mechanics definitions**

Append:

```ts
  it('loads resources, effects, resolution profiles, and cadence definitions for the slice', () => {
    const system = loadSystemModule(moduleUrl);

    expect(system.resources.resources.map((resource) => resource.id).sort()).toEqual([
      'action_surge',
      'channel_divinity',
      'hit_dice',
      'hit_points',
      'second_wind',
      'spell_slot_1',
      'spell_slot_2'
    ]);
    expect(system.effects.effects.map((effect) => effect.id).sort()).toEqual([
      'blinded',
      'charmed',
      'concentration',
      'frightened',
      'grappled',
      'incapacitated',
      'invisible',
      'paralyzed',
      'poisoned',
      'prone',
      'restrained',
      'unconscious'
    ]);
    expect(system.resolution?.profiles.map((profile) => profile.id)).toEqual(
      expect.arrayContaining([
        'ability_check',
        'saving_throw',
        'weapon_attack',
        'spell_attack',
        'spell_save'
      ])
    );
    expect(system.cadence?.definitions.counters.map((counter) => counter.id)).toContain('round');
  });
```

- [ ] **Step 2: Run and verify failure**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts --no-file-parallelism
```

Expected: FAIL because mechanics definitions are absent.

- [ ] **Step 3: Add resources and recoveries**

Update `schema/resources.yaml`:

```yaml
resources:
  - id: hit_points
    visibility: public
    initialValue:
      kind: character_pointer
      source: derived_cache
      path: /defense/hitPointsMax
    maxValue:
      kind: character_pointer
      source: derived_cache
      path: /defense/hitPointsMax
  - id: hit_dice
    visibility: public
    initialValue:
      kind: character_pointer
      source: derived_cache
      path: /resources/hitDiceMax
    maxValue:
      kind: character_pointer
      source: derived_cache
      path: /resources/hitDiceMax
  - id: second_wind
    visibility: public
    initialValue:
      kind: character_pointer
      source: derived_cache
      path: /resources/secondWindMax
    maxValue:
      kind: character_pointer
      source: derived_cache
      path: /resources/secondWindMax
  - id: action_surge
    visibility: public
    initialValue:
      kind: character_pointer
      source: derived_cache
      path: /resources/actionSurgeMax
    maxValue:
      kind: character_pointer
      source: derived_cache
      path: /resources/actionSurgeMax
  - id: channel_divinity
    visibility: public
    initialValue:
      kind: character_pointer
      source: derived_cache
      path: /resources/channelDivinityMax
    maxValue:
      kind: character_pointer
      source: derived_cache
      path: /resources/channelDivinityMax
  - id: spell_slot_1
    visibility: public
    initialValue:
      kind: character_pointer
      source: derived_cache
      path: /resources/spellSlots/1
    maxValue:
      kind: character_pointer
      source: derived_cache
      path: /resources/spellSlots/1
  - id: spell_slot_2
    visibility: public
    initialValue:
      kind: character_pointer
      source: derived_cache
      path: /resources/spellSlots/2
    maxValue:
      kind: character_pointer
      source: derived_cache
      path: /resources/spellSlots/2
recoveries:
  - id: short_rest
    requirements:
      minimumElapsed:
        unit: minute
        amount: 60
      interruptionsInvalidate: true
    resourceChanges:
      - resourceId: second_wind
        mode: restore_to_max
      - resourceId: action_surge
        mode: restore_to_max
      - resourceId: channel_divinity
        mode: restore_by_amount
        amount: 1
  - id: long_rest
    requirements:
      minimumElapsed:
        unit: hour
        amount: 8
      interruptionsInvalidate: true
    resourceChanges:
      - resourceId: hit_points
        mode: restore_to_max
      - resourceId: hit_dice
        mode: restore_to_max
      - resourceId: second_wind
        mode: restore_to_max
      - resourceId: action_surge
        mode: restore_to_max
      - resourceId: channel_divinity
        mode: restore_to_max
      - resourceId: spell_slot_1
        mode: restore_to_max
      - resourceId: spell_slot_2
        mode: restore_to_max
```

- [ ] **Step 4: Add effects, resolution, and cadence**

Update `schema/effects.yaml` with one effect per condition plus `concentration`. Use:

- `visibility: public`
- `exclusiveSlotKey` equal to the condition id for exclusive conditions
- `exclusiveBehavior: supersede`
- `duration.kind: indefinite` for conditions without a fixed expiry
- `duration.kind: step_count` with `counter: round` for concentration or one-round effects

After adding those effect definitions, update the supported condition records in `compendium/records/conditions.yaml` so `data.appliedMechanically: true`.

Correction after review: Phase 1 condition effects are runtime-trackable markers only. They do not yet automate full rules modifiers such as disadvantage, movement denial, action denial, save failures, or critical-hit behavior, so condition records must keep `data.appliedMechanically: false` while retaining `runtimeEffectId` links to the effect definitions.

Create `resolution/profiles.yaml` with pointer-based profiles:

- `ability_check`: `/checks/default/total`
- `saving_throw`: `/saves/default/total`
- `weapon_attack`: `/attacks/default/hitBonus` against opponent `/defense/armorClass`
- `spell_attack`: `/spellcasting/spellAttackModifier` against opponent `/defense/armorClass`
- `spell_save`: actor `/spellcasting/spellSaveDc` against opponent save pointer `/saves/default/total`

Create `cadence/definitions.yaml` by adapting `systems/reference-adventure/0.1.0/cadence/definitions.yaml`; ensure it has `round` as the primary combat counter and slots for action, bonus action, reaction, and movement if the current cadence schema supports those slot keys.

Add `resolution` and `cadence` blocks to `module.yaml`.

- [ ] **Step 5: Run tests and validation**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts tests/character-state/definition-loader.test.ts tests/resolution/profile-loader.test.ts tests/cadence/definition-loader.test.ts --no-file-parallelism
npm run module:check -- dnd5e-basic@1.0.0
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add tests/modules/dnd5e-basic-module.test.ts systems/dnd5e-basic/1.0.0
git commit -m "feat: add dnd5e basic mechanics definitions"
```

---

### Task 9: Add Authoring Examples And Live-Play Proof Checklist

**Files:**

- Modify: `tests/modules/dnd5e-basic-module.test.ts`
- Create: `systems/dnd5e-basic/1.0.0/examples/fighter_attack.yaml`
- Create: `systems/dnd5e-basic/1.0.0/examples/cleric_guiding_bolt.yaml`
- Create: `systems/dnd5e-basic/1.0.0/examples/channel_divinity_turn_undead.yaml`
- Create: `systems/dnd5e-basic/1.0.0/examples/short_rest_recovery.yaml`
- Create: `systems/dnd5e-basic/1.0.0/examples/goblin_encounter.yaml`
- Create: `systems/dnd5e-basic/1.0.0/examples/undead_encounter.yaml`
- Create: `systems/dnd5e-basic/1.0.0/examples/the-shrine-below-briarbridge.md`

- [ ] **Step 1: Add failing tests for examples**

Add imports:

```ts
import { loadModuleExampleEntries, runModuleExamples } from '../../src/modules/examples.js';
```

Append:

```ts
  it('keeps starter proof examples authoring-only and runnable', async () => {
    const system = loadSystemModule(moduleUrl);
    const examplesDir = new URL('../../systems/dnd5e-basic/1.0.0/examples/', import.meta.url);
    const entries = loadModuleExampleEntries(examplesDir.pathname);

    expect(entries.map((entry) => entry.id).sort()).toEqual([
      'channel_divinity_turn_undead',
      'cleric_guiding_bolt',
      'fighter_attack',
      'goblin_encounter',
      'short_rest_recovery',
      'undead_encounter'
    ]);

    const results = await runModuleExamples(system, examplesDir.pathname);

    expect(results.every((result) => result.ok)).toBe(true);
  });
```

- [ ] **Step 2: Run and verify failure**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts --no-file-parallelism
```

Expected: FAIL because examples are absent.

- [ ] **Step 3: Add examples**

Create examples using the existing example schema patterns from `systems/reference-adventure/0.1.0/examples/`.

Required example intent:

- `fighter_attack.yaml`: level 3 Fighter attacks a Goblin Warrior with a weapon profile.
- `cleric_guiding_bolt.yaml`: level 3 Cleric makes a spell attack and spends a level 1 slot.
- `channel_divinity_turn_undead.yaml`: Cleric uses Channel Divinity against Skeleton or Zombie and applies supported condition/effect output.
- `short_rest_recovery.yaml`: Fighter recovers `second_wind` and `action_surge`.
- `goblin_encounter.yaml`: starts combat with Fighter, Cleric, Goblin Minion, and Goblin Warrior.
- `undead_encounter.yaml`: starts combat with Cleric, Skeleton, and Zombie.

Create `the-shrine-below-briarbridge.md` with:

- title
- scene 1 road/trail approach
- scene 2 abandoned shrine threshold
- scene 3 lower shrine chamber
- encounter sequence
- validation checklist
- explicit note: this is authoring/proof material and not runtime campaign data

- [ ] **Step 4: Run example tests and module validation**

Run:

```bash
./node_modules/.bin/vitest run tests/modules/dnd5e-basic-module.test.ts tests/modules/examples.test.ts --no-file-parallelism
npm run module:check -- dnd5e-basic@1.0.0
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add tests/modules/dnd5e-basic-module.test.ts systems/dnd5e-basic/1.0.0
git commit -m "feat: add dnd5e basic starter proof examples"
```

---

### Task 10: Final Integration Verification And Documentation

**Files:**

- Modify: `systems/dnd5e-basic/1.0.0/README.md`
- Modify: `docs/current-state.md`
- Modify: `docs/dnd-srd-and-campaign-phases-and-epics.md`

- [ ] **Step 1: Add final README scope**

Update `systems/dnd5e-basic/1.0.0/README.md` with:

- exact supported classes, subclasses, backgrounds, species
- spell list
- item/creature scope summary
- starter proof packaging boundary
- SRD attribution note
- explicit deferrals

- [ ] **Step 2: Update project docs without claiming full D&D completion**

Update `docs/current-state.md` and `docs/dnd-srd-and-campaign-phases-and-epics.md` to state:

- first focused `dnd5e-basic` slice exists if all final verification passes
- it is not a full D&D game
- Phase 1 still requires live-play proof if that proof has not been manually completed

- [ ] **Step 3: Run full verification**

Run:

```bash
npm run module:check -- dnd5e-basic@1.0.0
npm run check
npm test
```

Expected:

- module check exits 0
- TypeScript exits 0
- Vitest exits 0 with all tests passing

- [ ] **Step 4: Commit**

```bash
git add systems/dnd5e-basic/1.0.0/README.md docs/current-state.md docs/dnd-srd-and-campaign-phases-and-epics.md
git commit -m "docs: document dnd5e basic module slice"
```

---

## Implementation Notes

- Do not add a new runtime campaign/adventure/scene artifact shape.
- Do not add unsupported SRD records just because they are adjacent in source files.
- Do not add Wizard class support. Sage-origin Wizard appendix spells are spell records only.
- Do not add Druid spell support.
- Do not add arbitrary Human feat selection.
- If module validation reveals current schemas cannot express a needed D&D concept, first try module-owned `data` fields and relationships. Only modify core runtime if an existing approved capability family cannot be exercised otherwise.
- When copying SRD content, keep excerpts bounded to the rule/record being authored and maintain source attribution.

## Final Required Verification

Before marking the implementation complete:

```bash
npm run module:check -- dnd5e-basic@1.0.0
npm run check
npm test
```

If `npm test` fails with a `better-sqlite3` `NODE_MODULE_VERSION` mismatch, run:

```bash
npm rebuild better-sqlite3
npm test
```

Report the first failure and its exact output if any verification command still fails after the rebuild.
