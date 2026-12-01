This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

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

Creature records are compendium data. A record keys its `skills` by skill id,
with the bonus of each skill the creature is proficient in, and gives each
action with an `attackBonus` an `id`: the item id of the weapon it uses when the
weapon is in the creature's `gear` (`scimitar`, `light_crossbow`), else a name
of its own (`bite`, `slam`). The creature schema checks the form of both, and
that each action with an `attackBonus` has an `id`;
`libs/game-systems/src/bundled-systems/srd5e-basic/compendium-records.spec.ts`
checks that each skill exists, that an attack with a weapon of the gear takes
the weapon's id, and that each action's id is unique.

The GM brings a creature into play with `instantiate_encounter_entity`. The
entity's module state is the record's `data`, and the `srd5e_v1` provider
computes its derived cache from it each time a check reads it, at the paths of
a character's cache:

- `/defense/armorClass` and `/defense/hitPointsMax`: the record's `armorClass`
  and `hitPoints.average`.
- `/checks/<ability>/total`: the ability's `modifier`.
- `/saves/<ability>/total`: the ability's `save`.
- `/skills/<skill>/total`: the record's bonus for the skill, else the
  `modifier` of the skill's ability, for each of the 18 skills.
- `/attacks/<action id>/hitBonus`: the `attackBonus` of each attack action.

So a weapon or spell attack against a creature reads its Armor Class, a spell
save reads its saving throw, and the creature's own checks, saves and attacks
read its numbers. A creature record without these numbers, a skill the
compendium lacks, and an attack action without an id of its own fail the check
with an error that names the entity and the record.

The example files may use temporary character-shaped NPC proxies only because
the current authoring example harness runs deterministic tools against
character subjects.

## Runtime Mechanics

The module declares resources, recoveries, effects, resolution profiles, and
combat and time definitions (`cadence/`) for the focused slice. Condition
effects are runtime tracking markers only in this slice; they do not yet automate all 5e condition
modifiers such as disadvantage, movement denial, action denial, automatic save
failures, or critical-hit behavior.

The resolution profiles take parameters, which the GM passes as
`profileArguments`:

- `ability_check`: `ability`, one of the six abilities; it adds the ability
  modifier.
- `skill_check`: `skill`, one of the 18 skills; it adds the skill's ability
  modifier, and the proficiency bonus when the sheet records proficiency in it.
- `saving_throw`: `ability`; it adds the ability modifier, and the proficiency
  bonus for the saving throws of the character's class (Fighter: Strength and
  Constitution; Cleric: Wisdom and Charisma).
- `spell_save`: `ability`, the saving throw the spell calls for (the spell
  record's `saveAbility`), which the target rolls against the caster's spell
  save DC.
- `weapon_attack`: `weapon`, the item id of one of the actor's equipped
  weapons, or for a creature the id of one of its attack actions; it adds that
  weapon's or action's attack bonus. A weapon the character has not equipped has
  no bonus, and the attack fails with an error that names the path it read
  (`/attacks/<weapon>/hitBonus`).
- `spell_attack` takes none.

The `srd5e_v1` provider computes these totals into the derived cache, under
`/checks/<ability>`, `/skills/<skill>`, `/saves/<ability>` and
`/attacks/<weapon>/hitBonus`. The resources read the class's limited features
from `/resources/featureUses/<feature id>` and its spell slots from
`/resources/spellSlots/<spell level>`; a class without one gets the resource's
default of 0.

## What The Provider Reads From The Compendium

The `srd5e_v1` provider keeps no copy of this module's data. It reads every
number from the compendium records, and applies the SRD 5.2.1 rules to them:

- `class`: `hitDie`, `savingThrowProficiencies`, `weaponProficiencies`,
  `armorTraining`, `spellcastingAbility`, the `offers_spell` and
  `grants_feature` relationships, and `levels`, the class table with one row
  per level: `proficiencyBonus`, `featureUses` by feature id (`second_wind`,
  `action_surge`, `channel_divinity`), which the provider copies to the derived
  cache as they are, `spellSlots` by spell level, `preparedSpells`, and, which
  the provider does not read yet, `weaponMastery` and `cantrips`.
- `subclass`: `classId`, the class a subclass selection belongs to, and its
  `grants_feature` relationships.
- `species`: its `grants_feature` relationships; a granted `feature`'s
  `hitPointBonusPerLevel` raises the Hit Point maximum (Dwarven Toughness).
- `feature`: `level`, and `alwaysPreparedSpellIds`, the spells a class or
  subclass feature always has prepared from that class level (Life Domain
  Spells).
- `background`: its `grants_feat` relationships.
- `item`: `itemType`, armor's `armorClass.base`, `addsDexterity` and
  `dexterityCap`, a shield's `armorClass.bonus`, and a weapon's
  `weaponCategory` (`simple` or `martial`), `weaponType` (`melee` or `ranged`)
  and `properties` (`finesse`).
- `spell`: `level`, 0 for a cantrip.
- `skill`: `ability`, for the 18 skills.
- `creature`: `armorClass`, `hitPoints.average`, each ability's `modifier` and
  `save`, `skills` by skill id, and each action's `id` and `attackBonus` (see
  "Items And Creatures").

Hit points are the hit die's highest roll plus the Constitution modifier at
level 1, and its fixed value (half the die plus one) plus the Constitution
modifier for each later level. Armor Class is 10 plus the Dexterity modifier, or
the armor's base plus the Dexterity modifier it allows, plus a shield's bonus
for a class trained with shields. A weapon's attack bonus is the Strength
modifier for a melee weapon, the Dexterity modifier for a ranged one, the better
of the two for a finesse weapon, plus the proficiency bonus when the class is
proficient with the weapon's category.

A sheet names its class, species and background by the record's name or id, and
its items and skills by id. A class, species, background, item or skill the
compendium lacks, an item in a slot it does not fit, a record without the data
above, and a level beyond the class table fail the compile with an error that
names the character and the record. When a session opens, a stored character
that fails to compile keeps its stored derived state and resources as they are,
and the owner audit names it; a call that compiles it on purpose, such as a
sheet reload, fails.

## Owned Items And Prepared Spells

The `srd5e_v1` provider also sets the rules for a character's owned items and
prepared spells, from its sheet and these records:

- A character wears one suit of armor (an `armor` item) and wields one shield
  (a `shield` item) at a time, whatever assignment key each is equipped under.
  An item the compendium lacks is neither.
- A character prepares only spells its class offers, or spells a feature always
  has prepared. A Fighter prepares none.
- A Cleric prepares a spell of level 1 or higher only of a level it has spell
  slots for: level 1 spells at levels 1 and 2, and level 2 spells too at level 3.
- A Cleric prepares as many spells of level 1 or higher as the class table's
  `preparedSpells`: 4, 5 and 6 at levels 1, 2 and 3, as in the SRD 5.2.1
  Cleric table. Cantrips do not count, and neither do the Life Domain spells
  (Aid, Bless, Cure Wounds, Lesser Restoration), which a Life Domain Cleric
  always has prepared from level 3.
- The spells a feature always has prepared stay prepared. From the level the
  feature comes at, the derived state lists the character's prepared spells in
  their order, then each of these spells they lack: a Cleric who reaches level 3
  has them without preparing them, and one who unprepares one keeps it.

`list_power_state` states these limits and the spells the character always has
prepared, `prepare_power` and
`set_owned_item_location` refuse a change they forbid with an error that names
the rule, and moving an item to carried is always allowed. A sheet reload
brings the character's collection in line with the reloaded sheet: it walks
the items that are not carried oldest first, and the prepared spells by id,
keeps each one the rules allow next to the ones kept before it, and moves the
other items back to carried and unprepares the other spells. The reload's
result names what it changed and why (`reload_character_yaml`,
`/character reload`), and so does the audit (`owned_collection_reconciled`).
The derived state is then compiled from the reconciled items and spells: Armor
Class, attacks and prepared spells read the character's owned items and
prepared spells alone, so a character with nothing equipped has no armor,
shield or weapon attack, and one with nothing prepared has no prepared spell
but the ones a feature always has prepared.
The sheet's `equipped` and `preparedSpells` seed a new character. A sheet
reload does not apply edits to them: it only moves back to carried, or
unprepares, what the reloaded sheet's rules refuse.

The sheet does not record the spells of the Acolyte's Magic Initiate feat, so a
prepared one counts against the Cleric's limit, and the slice has no Divine
Order choice. When a character may change its prepared spells (after a Long
Rest) is left to the GM.

The `skill_check` profile's values and the character schema's skill enums list
the skills again, because neither format can read the compendium; the specs in
`libs/game-systems/src/bundled-systems/srd5e-basic/skill-lists.spec.ts` keep
them in step with the `skill` records.

## Skill Proficiencies

A sheet records its skill proficiencies under `mechanics.skillProficiencies`, by
source and by skill id: `class`, two skills from the class's list, and
`background`, the two skills of the background. Character creation gives each class a fixed starter
pair (Fighter: Perception and Survival; Cleric: Medicine and Persuasion), which
no background of the slice repeats, and each background its own pair. A player
may change the class pair to any two skills of the class's list in the exported
YAML; the character schema checks both pairs.

## Starter Proof Packaging

`examples/` is authoring-only. It contains runnable validation examples and the
`the-shrine-below-briarbridge.md` proof checklist. It is not a runtime campaign,
not a campaign seed, not an adventure schema, and not a scene artifact model.

The current one-operation example harness cannot express combined transactions
such as spell attack plus spell-slot spend or Channel Divinity spend plus effect
application. Those limitations are called out in the proof checklist.

An example authors each character's derived cache, because the harness runs the
tools without the provider. Every authored value must be what the `srd5e_v1`
provider compiles from the character's sheet. A creature stand-in is the
exception: its hit points and Armor Class are its creature record's, and it
carries no class feature uses or spell slots;
`libs/game-systems/src/bundled-systems/srd5e-basic/example-derived-caches.spec.ts`
checks it.

## SRD Sources And License

This folder, `examples/` included, is licensed under the Creative Commons
Attribution 4.0 International License (CC-BY-4.0), not under the code license of
the rest of the repository. `LICENSE` holds the license's legal code, and the
statement at the top of this file is the attribution the SRD 5.2.1 asks for.

The module's rules and compendium records are adapted from the SRD 5.2.1, not
copied from it: their `summary` and `text` fields summarize the SRD's rules in
new words, their data restate its names and numbers in this module's format, and
they cover only the selection this README lists.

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
- No skill proficiencies from Human Skillful or the Skilled feat on the sheet,
  and no free choice of the class's skills during character creation
- No Fighting Style or Divine Order choice on the sheet, so the derived state
  leaves out the Defense feat's Armor Class bonus and the Protector's armor and
  weapon training
- No Druid spell support
- No full 5e spellcasting model for spellbooks or known-spell classes
- No attunement, charges, containers, or rich loot semantics
- No full automated condition modifier engine
- No runtime starter campaign, adventure, or scene artifact shape
- No claim to be fully compatible with fifth edition
