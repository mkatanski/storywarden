# First dnd5e-basic Module Slice Design

Date: 2026-04-24
Status: Approved in brainstorming, written for review

## 1. Summary

This spec defines the Phase 1 epic `First dnd5e-basic module slice`.

The goal is to ship the smallest real, playable SRD-based D&D module on top of
the already-finished platform foundations:

- rules and compendium access
- derived values and progression
- owned runtime collections
- entity instantiation
- deterministic resolution, cadence, resources, effects, audit, and prompts

The module should be:

- `systems/dnd5e-basic/1.0.0/`

The accepted first slice is a focused level 1-3 proof:

- Fighter 1-3
- Cleric 1-3
- Champion Fighter
- Life Domain Cleric
- four SRD backgrounds
- four low-leakage SRD species
- curated Cleric spell access through level 2 spells
- a tiny Sage-only Wizard-origin spell appendix
- starting-package equipment plus practical adventuring basics
- eight low-level creatures
- a named starter proof outline in authoring examples and live-play checklist

This is not a full D&D game. It is the first shippable module slice that proves
the platform can run a real SRD-compatible game loop without turning the core
runtime into a D&D-specific engine.

## 2. Source Of Truth

The primary source of truth for content selection and rules text is the SRD 5.2.1,
from https://www.dndbeyond.com/srd:

- `SRD-5.2.1/`: a local markdown copy of the SRD, one file per chapter
- `SRD_CC_v5.2.1.pdf`: the SRD as published

Use the markdown files where available because they are structured and easier to
normalize:

- `02-character-creation.md`
- `03-classes/fighter.md`
- `03-classes/cleric.md`
- `04-character-origins.md`
- `05-feats.md`
- `06-equipment.md`
- `07-spells/*.md`
- `08-rules-glossary.md`
- `11-monsters/*.md`
- `12-animals/*.md`

Every shipped rule section and compendium record should carry source attribution
back to SRD 5.2.1. The module should not rely on model memory for exact rules,
stat blocks, spell text, or item data.

## 3. Goals

Primary goals:

- Ship a real `dnd5e-basic` module slice, not only smoke-test fixtures.
- Keep all system-specific behavior in module data and approved provider seams.
- Prove character creation, import, progression, inventory, spell preparation,
  creature instantiation, combat cadence, rests, and rules lookup.
- Keep durable mechanics and state changes deterministic and auditable.
- Keep the AI GM authoritative for narration and pacing, not rules truth.
- Provide enough starter proof material to run a coherent 2-3 scene live play
  test.

Non-goals:

- Full D&D SRD coverage.
- A finished D&D game.
- A new runtime campaign, adventure, quest, or scene artifact model.
- Vector retrieval.
- Plugin or hybrid module execution.
- A universal spell scripting engine.
- D&D-specific logic embedded directly in the core runtime.

## 4. Supported Player Options

The module supports player characters from level 1 through level 3 only.

Supported classes:

- `Fighter`, levels 1-3
- `Cleric`, levels 1-3

Supported subclasses:

- `Champion`, selected at Fighter level 3
- `Life Domain`, selected at Cleric level 3

Class records may include descriptive relationships for the supported class
surface, but only level 1-3 features are active advancement content in this
slice. Level 4+ features must not appear in canonical selectable runtime paths.

Supported backgrounds:

- `Acolyte`
- `Criminal`
- `Sage`
- `Soldier`

Supported species:

- `Human`
- `Dwarf`
- `Halfling`
- `Orc`

Multiclassing is deferred. Character creation and progression accept only one
class track.

## 5. Origin And Species Scope Controls

The selected origin set has hidden dependency risk. The module must constrain
that risk explicitly.

Human:

- Human is supported.
- Human `Versatile` is constrained to `Skilled` in Phase 1.
- This follows the SRD-recommended option and prevents Human from becoming a
  back door into every Origin feat and every spell list.

Acolyte:

- Acolyte is supported.
- `Magic Initiate (Cleric)` is supported only against the Phase 1 Cleric spell
  subset.
- It does not grant access to the full Cleric spell list.

Sage:

- Sage is supported.
- `Magic Initiate (Wizard)` is supported only through a tiny Wizard-origin
  appendix:
  - `Mage Hand`
  - `Minor Illusion`
  - `Prestidigitation`
  - `Detect Magic`
- These records are available only through Sage-origin Magic Initiate support.
- They do not imply Wizard class support, Wizard spellbook support, or a Wizard
  spell list beyond this appendix.

Soldier and Criminal:

- Soldier and Criminal are supported as written for the slice.
- Their feat and equipment support must remain bounded to the selected records.

Deferred origin/species scope:

- `Magic Initiate (Druid)`
- arbitrary Human Origin feat selection
- Dragonborn
- Elf
- Gnome
- Goliath
- Tiefling

Reason:

- the deferred species introduce breath weapons, lineage spells, extra
  spell-access paths, size/form changes, teleport/damage riders, or similar
  runtime semantics that are not needed for the first playable proof.

## 6. Spell Scope

The module supports Cleric prepared casting through Cleric level 3.

Supported Cleric cantrips:

- `Guidance`
- `Sacred Flame`
- `Thaumaturgy`
- `Light`
- `Resistance`
- `Spare the Dying`

Supported Cleric level 1 spells:

- `Bless`
- `Cure Wounds`
- `Guiding Bolt`
- `Shield of Faith`
- `Healing Word`
- `Command`
- `Detect Magic`
- `Bane`

Supported Cleric level 2 spells:

- `Aid`
- `Hold Person`
- `Lesser Restoration`
- `Prayer of Healing`
- `Spiritual Weapon`
- `Zone of Truth`

Supported Sage-only Wizard-origin appendix:

- `Mage Hand`
- `Minor Illusion`
- `Prestidigitation`
- `Detect Magic`

Spell runtime support should prove:

- spell access refs
- prepared spell state
- spell slot ceilings
- spell slot spending
- long-rest slot recovery
- spell attack modifier
- spell save DC
- concentration as an effect/runtime rule
- supported spell-linked rolls, saves, attacks, and effects where existing
  deterministic services can represent them

Spell runtime support should not attempt to automate every spell effect. Exact
spell text and structured metadata live in compendium/rules records; the
deterministic runtime handles the supported rolls, resources, effects, and audit
events.

## 7. Equipment And Item Scope

The item catalog is limited to:

- all weapons and armor appearing in the supported Fighter, Cleric, Acolyte,
  Criminal, Sage, and Soldier starting packages
- arrows
- quiver
- holy symbol variants needed by Cleric and Acolyte
- healer's kit
- potion of healing
- torch
- rope
- rations
- waterskin
- backpack
- crowbar
- thieves' tools

Coins may appear as static starting inventory values. They are not an economy
subsystem.

Runtime item support should prove:

- carried state
- equipped state
- item quantities
- armor AC contribution
- shield AC contribution
- weapon attack lookup
- spellcasting focus presence
- consumables for potion of healing and healer's kit where practical

Deferred item scope:

- full mundane equipment catalog
- full magic item catalog
- shops and economy
- crafting
- containers
- attunement
- charges
- ammunition recovery automation
- encumbrance automation
- loot flow

## 8. Creature Scope

Reusable shipped module data includes these creature records:

- `Goblin Minion`
- `Goblin Warrior`
- `Goblin Boss`
- `Bandit`
- `Skeleton`
- `Zombie`
- `Wolf`
- `Giant Rat`

This set is intentionally mixed:

- Goblins prove stealth, advantage-sensitive attacks, ranged/melee choices,
  shields/armor, and bonus-action escape.
- Bandit proves ordinary humanoid combat and social/ambush framing.
- Skeleton and Zombie prove undead lookup, Cleric relevance,
  vulnerabilities/immunities, and `Turn Undead`/radiant interactions.
- Wolf and Giant Rat prove beasts, simple animal behavior, pack pressure, and
  low-level wilderness pressure.
- Goblin Boss is the only first-slice boss and should be used mainly for level
  2-3 proof.

The module should not include a broad bestiary in Phase 1.

## 9. Core Mechanics Surface

The first slice should prove these mechanics through existing platform
capabilities:

- d20 checks
- saving throws
- attack rolls
- damage basics
- contests where needed by supported content
- initiative
- encounter cadence
- short rest recovery
- long rest recovery
- hit points
- hit dice
- death save basics
- Fighter `Second Wind`
- Fighter `Action Surge`
- Cleric spell slots
- Cleric prepared spells
- Cleric `Channel Divinity`
- Cleric `Divine Spark`
- Cleric `Turn Undead`
- Life Domain feature records
- Champion feature records

Condition/effect records needed by the supported spells, features, and
creatures include at least:

- `Blinded`
- `Charmed`
- `Frightened`
- `Grappled`
- `Incapacitated`
- `Invisible`
- `Paralyzed`
- `Poisoned`
- `Prone`
- `Restrained`
- `Unconscious`

Condition records are retrieval content. Mechanically applied conditions must
map explicitly to runtime effect definitions so compendium condition identity
does not diverge from live effect identity.

## 10. Starter Proof Content

The named starter proof is:

- `The Shrine Below Briarbridge`

It exists as authoring/proof material, not runtime campaign content.

Recommended proof flow:

- Scene 1: road or trail approach with a hidden Goblin or Bandit complication.
- Scene 2: abandoned shrine threshold with exploration checks, a trap or
  blocked passage, and Giant Rat or Wolf pressure.
- Scene 3: lower shrine chamber with undead disturbance and a Goblin Boss or
  mixed goblin encounter depending on party level.
- Optional social beat: a frightened informant can be described in the proof
  script without requiring `Commoner` as shipped creature data.

Packaging rule:

- real reusable game content ships as normal module data
- examples contain only proof framing and validation material
- `examples/` remains authoring-only and must not become a hidden runtime
  campaign system
- no Phase 1 runtime shape is introduced for `starter_campaign`, `adventure`,
  `quest`, `scene`, or campaign artifacts

Examples may contain:

- example flow
- scene sequence
- encounter sequence
- validation scenarios
- live-play proof script/checklist

Examples must not affect runtime boot.

## 11. Module Structure

The module should be authored under:

```text
systems/dnd5e-basic/1.0.0/
```

Expected authored areas:

```text
systems/dnd5e-basic/1.0.0/
  README.md
  module.yaml
  schema/
  creation/
  rules/
  compendium/
  resolution/
  cadence/
  prompts/en/
  templates/characters/
  examples/
```

`module.yaml` declares these capability families:

- `rules_compendium_access`
- `advancement_derived_actor_state`
- `owned_runtime_collections`
- `entity_instantiation`

`schema/` defines the canonical D&D character sheet shape for this slice.

`creation/` constrains character creation to the accepted Phase 1 options.

`rules/` contains normalized SRD rules sections needed for the supported slice.

`compendium/` contains:

- kind definitions
- source catalog
- play-bundle recipes
- records for classes
- records for subclasses
- records for backgrounds
- records for species
- records for feats
- records for features
- records for spells
- records for items
- records for creatures
- records for conditions

`resolution/`, `cadence/`, `schema/resources.yaml`, and
`schema/effects.yaml` define mechanics hooks for the supported slice.

`templates/characters/` ships at least:

- one Fighter starter template
- one Cleric starter template

`examples/` contains starter proof material and validation scenarios only.

`prompts/en/` sets the D&D Basic GM contract, narration, and rules-rulings
behavior.

## 12. Retrieval And Compendium Requirements

The module should support at least these retrieval use cases:

- exact spell lookup by id, name, or alias
- exact item lookup by id, name, or alias
- exact creature lookup by id, name, or alias
- text search across core rules sections
- spells filtered by level
- spells filtered by source class or origin appendix
- features filtered by class and level
- items filtered by category
- creatures filtered by challenge rating or tag
- traversal from a class to level-qualified features
- traversal from a class or origin to legal spell access
- traversal from a spell or feature to linked rules sections
- play-bundle assembly for spell use, feature use, attacks, rest/recovery, and
  creature lookup

Compendium records remain immutable authored source material. Runtime mutable
state belongs in existing runtime stores and owned collections.

## 13. Explicit Deferrals

Deferred player options:

- all classes except Fighter and Cleric
- all subclasses except Champion and Life Domain
- multiclassing
- level 4+ advancement
- ASI runtime handling
- general feats beyond records strictly needed by supported origins/classes
- full species list

Deferred spell scope:

- full Cleric spell list
- Wizard class support
- Wizard spellbook support
- Druid spell support
- known-spell classes
- spell-granted creature summoning
- a universal spell scripting engine

Deferred item scope:

- full mundane equipment table
- full magic item catalog
- economy
- crafting
- containers
- attunement
- charges
- encumbrance automation

Deferred creature/content scope:

- full monster bestiary
- legendary actions
- lair actions
- conjure/summon creature handling
- persistent non-encounter creature lifecycle
- runtime starter campaign/adventure artifact model

Deferred platform scope:

- vector retrieval
- plugin or hybrid system-module execution
- Phase 2 setting/world layer
- Phase 2 campaign artifact model
- Phase 3 text-first import

## 14. Risks And Mitigations

Origin feat leakage:

- Risk: Human and Magic Initiate silently expand the slice into all Origin feats
  and multiple spell lists.
- Mitigation: constrain Human to `Skilled`; constrain Acolyte and Sage Magic
  Initiate to declared source-specific spell subsets.

Spell effect overreach:

- Risk: trying to deterministically automate every spell effect turns Phase 1
  into a spell engine project.
- Mitigation: store exact SRD text and structured metadata; automate only
  supported rolls, resources, effects, and audit events.

Condition identity split:

- Risk: compendium condition records and runtime effect definitions become two
  competing identities.
- Mitigation: map mechanically applied condition records to runtime effect ids
  explicitly.

Adventure packaging drift:

- Risk: examples become a hidden runtime campaign artifact model.
- Mitigation: keep starter flow under examples/checklist; ship reusable game
  content as normal module data only.

Content transcription errors:

- Risk: hand-authored SRD records drift from source text.
- Mitigation: keep the slice small, require source attribution, validate module
  data, and exercise records through live-play proof.

Goblin Boss balance:

- Risk: Goblin Boss can overperform against level 1 characters.
- Mitigation: use it mainly for level 2-3 proof or as a non-solo encounter with
  clear GM guidance.

## 15. Validation Gates

Module validation:

```bash
npm run module:check -- dnd5e-basic@1.0.0
```

Repository validation:

```bash
npm run check
npm test
```

Targeted automated coverage should include:

- module discovery and loading
- compendium validation and lookup
- class/subclass progression through level 3
- Cleric prepared power access and spell-slot resources
- Fighter resources and rest recovery
- owned item collection state for starter gear
- creature instantiation for goblin and undead encounters
- condition/effect mapping for supported mechanical conditions
- examples validation for the starter proof material

Live-play proof should demonstrate:

- importing or creating one Fighter starter
- importing or creating one Cleric starter
- looking up supported rules, spells, items, and creatures
- spawning at least one goblin encounter
- spawning at least one undead encounter
- resolving attacks, saves, spell slot spending, Channel Divinity, Second Wind,
  short rest, and long rest recovery
- running `The Shrine Below Briarbridge` as a coherent 2-3 scene GM session
  without relying on unsupported runtime adventure artifacts

## 16. Acceptance Criteria

The epic is complete when:

- `systems/dnd5e-basic/1.0.0/` exists and validates.
- All supported records are sourced to SRD 5.2.1.
- Unsupported player options are rejected or absent from selectable runtime
  paths.
- Fighter and Cleric starter templates can be imported and used.
- Cleric prepared casting works for the supported spell subset.
- Fighter resources and rest recovery work for levels 1-3.
- Supported equipment can be carried/equipped and used for derived combat
  values where applicable.
- Supported creatures can be looked up and instantiated into encounters.
- The starter proof examples and checklist cover a coherent short adventure.
- No runtime campaign/adventure artifact model is introduced.
- `npm run check` and `npm test` pass.

