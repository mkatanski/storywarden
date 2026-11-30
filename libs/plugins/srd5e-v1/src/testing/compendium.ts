import type { AdvancementCompendium, AdvancementCompendiumRecord } from '@storywarden/characters';

// A small compendium in the shape of `srd5e-basic`'s, with the SRD 5.2.1 numbers, for the
// provider's specs. `libs/game-systems/src/bundled-systems/srd5e-basic/` compiles the real module.

function record(
  kind: string,
  id: string,
  name: string,
  data: unknown,
  relationships: AdvancementCompendiumRecord['relationships'] = []
): AdvancementCompendiumRecord {
  return { kind, id, name, relationships, data };
}

function links(kind: string, targetKind: string, ids: string[]) {
  return ids.map((id) => ({ kind, target: { kind: targetKind, id } }));
}

const fighter = record(
  'class',
  'fighter',
  'Fighter',
  {
    hitDie: 'd10',
    savingThrowProficiencies: ['strength', 'constitution'],
    weaponProficiencies: ['simple', 'martial'],
    armorTraining: ['light', 'medium', 'heavy', 'shield'],
    levels: [
      { level: 1, proficiencyBonus: 2, featureUses: { second_wind: 2 } },
      { level: 2, proficiencyBonus: 2, featureUses: { second_wind: 2, action_surge: 1 } },
      { level: 3, proficiencyBonus: 2, featureUses: { second_wind: 2, action_surge: 1 } }
    ]
  },
  links('grants_feature', 'feature', ['second_wind'])
);

const cleric = record(
  'class',
  'cleric',
  'Cleric',
  {
    hitDie: 'd8',
    savingThrowProficiencies: ['wisdom', 'charisma'],
    weaponProficiencies: ['simple'],
    armorTraining: ['light', 'medium', 'shield'],
    spellcastingAbility: 'wisdom',
    levels: [
      { level: 1, proficiencyBonus: 2, spellSlots: [2] },
      { level: 2, proficiencyBonus: 2, featureUses: { channel_divinity: 2 }, spellSlots: [3] },
      { level: 3, proficiencyBonus: 2, featureUses: { channel_divinity: 2 }, spellSlots: [4, 2] }
    ]
  },
  links('offers_spell', 'spell', ['guidance', 'bless', 'aid'])
);

/** A class with no armor training and only its first level, for the rules those leave out. */
const scholar = record('class', 'scholar', 'Scholar', {
  hitDie: 'd6',
  savingThrowProficiencies: ['intelligence', 'wisdom'],
  levels: [{ level: 1, proficiencyBonus: 2 }]
});

const item = (id: string, name: string, data: Record<string, unknown>) =>
  record('item', id, name, data);
const weapon = (id: string, name: string, category: string, type: string, properties: string[]) =>
  item(id, name, { itemType: 'weapon', weaponCategory: category, weaponType: type, properties });
const armor = (id: string, name: string, armorClass: Record<string, unknown>) =>
  item(id, name, { itemType: 'armor', equipSlot: 'body', armorClass });

const skill = (id: string, name: string, ability: string) =>
  record('skill', id, name, { ability });

export const testCompendium: AdvancementCompendium = [
  fighter,
  cleric,
  scholar,
  record('subclass', 'champion', 'Champion', { classId: 'fighter' }),
  record('subclass', 'life_domain', 'Life Domain', { classId: 'cleric' }),
  record(
    'species',
    'dwarf',
    'Dwarf',
    {},
    links('grants_feature', 'feature', ['dwarven_resilience', 'dwarven_toughness'])
  ),
  record('species', 'human', 'Human', {}, links('grants_feature', 'feature', ['human_skillful'])),
  record('feature', 'dwarven_resilience', 'Dwarven Resilience', {}),
  record('feature', 'dwarven_toughness', 'Dwarven Toughness', { hitPointBonusPerLevel: 1 }),
  record('feature', 'human_skillful', 'Skillful', {}),
  record('feature', 'second_wind', 'Second Wind', {}),
  record('background', 'acolyte', 'Acolyte', {}, links('grants_feat', 'feat', ['magic_initiate'])),
  record('background', 'soldier', 'Soldier', {}, links('grants_feat', 'feat', ['savage_attacker'])),
  armor('leather_armor', 'Leather Armor', { base: 11, addsDexterity: true }),
  armor('chain_shirt', 'Chain Shirt', { base: 13, addsDexterity: true, dexterityCap: 2 }),
  armor('chain_mail', 'Chain Mail', { base: 16, addsDexterity: false }),
  item('shield', 'Shield', { itemType: 'shield', equipSlot: 'off_hand', armorClass: { bonus: 2 } }),
  weapon('greatsword', 'Greatsword', 'martial', 'melee', ['heavy', 'two_handed']),
  weapon('longbow', 'Longbow', 'martial', 'ranged', ['ammunition', 'heavy', 'two_handed']),
  weapon('rapier', 'Rapier', 'martial', 'melee', ['finesse']),
  weapon('mace', 'Mace', 'simple', 'melee', []),
  item('torch', 'Torch', { itemType: 'adventuring_gear' }),
  skill('acrobatics', 'Acrobatics', 'dexterity'),
  skill('arcana', 'Arcana', 'intelligence'),
  skill('athletics', 'Athletics', 'strength'),
  skill('insight', 'Insight', 'wisdom'),
  skill('intimidation', 'Intimidation', 'charisma'),
  skill('perception', 'Perception', 'wisdom'),
  skill('religion', 'Religion', 'intelligence'),
  skill('survival', 'Survival', 'wisdom')
];
