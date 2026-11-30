# 5e SRD Basic 1.0.0

This is the first focused `srd5e-basic` module slice. It is a real SRD-backed
level 1-3 proof, not a complete 5e game.

## Supported Player Options

- Classes: Fighter, Cleric
- Subclasses: Champion, Life Domain
- Species: Human, Dwarf, Halfling, Orc
- Backgrounds: Acolyte, Criminal, Sage, Soldier
- Feats represented by the slice: Alert, Defense, Magic Initiate Cleric, Magic
  Initiate Wizard, Savage Attacker, Skilled

Human Versatile is bounded to Skilled. Acolyte Magic Initiate is bounded to the
slice's Cleric spell subset. Sage Wizard-origin spells are appendix spell
records only; this module does not support the Wizard class.

## Spells

Cleric cantrips:

- Guidance
- Light
- Resistance
- Sacred Flame
- Spare the Dying
- Thaumaturgy

Cleric level 1 spells:

- Bane
- Bless
- Command
- Cure Wounds
- Detect Magic
- Guiding Bolt
- Healing Word
- Shield of Faith

Cleric level 2 spells:

- Aid
- Hold Person
- Lesser Restoration
- Prayer of Healing
- Spiritual Weapon
- Zone of Truth

Sage Wizard-origin appendix spells:

- Detect Magic
- Mage Hand
- Minor Illusion
- Prestidigitation

## Items And Creatures

The item records cover Fighter and Cleric starter equipment, selected background
gear, practical adventuring gear, healing supplies, and creature gear needed by
the shipped encounters.

Creature records:

- Bandit
- Giant Rat
- Goblin Boss
- Goblin Minion
- Goblin Warrior
- Skeleton
- Wolf
- Zombie

Creature records are compendium data. The example files may use temporary
character-shaped NPC proxies only because the current authoring example harness
runs deterministic tools against character subjects.

## Runtime Mechanics

The module declares resources, recoveries, effects, resolution profiles, and
combat and time definitions (`cadence/`) for the focused slice. Condition
effects are runtime tracking markers only in this slice; they do not yet automate all 5e condition
modifiers such as disadvantage, movement denial, action denial, automatic save
failures, or critical-hit behavior.

Generic ability check and saving throw profiles intentionally use neutral
default totals until ability-specific profile selection exists.

## Starter Proof Packaging

`examples/` is authoring-only. It contains runnable validation examples and the
`the-shrine-below-briarbridge.md` proof checklist. It is not a runtime campaign,
not a campaign seed, not an adventure schema, and not a scene artifact model.

The current one-operation example harness cannot express combined transactions
such as spell attack plus spell-slot spend or Channel Divinity spend plus effect
application. Those limitations are called out in the proof checklist.

## SRD Attribution

This module is based on the local SRD 5.2.1 source documents used during
authoring:

- `SRD-5.2.1/`
- `SRD_CC_v5.2.1.pdf`

Every rules and compendium record keeps source metadata pointing back to the SRD
document section used for that record.

## Explicit Deferrals

- No Wizard, Rogue, Druid, or other deferred classes
- No Elf, Dragonborn, Gnome, Goliath, Tiefling, or other deferred species
- No arbitrary Human feat selection
- No Druid spell support
- No full 5e spellcasting model for spellbooks or known-spell classes
- No attunement, charges, containers, or rich loot semantics
- No full automated condition modifier engine
- No runtime starter campaign, adventure, or scene artifact shape
- No claim to be fully compatible with fifth edition
