import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import YAML from 'yaml';
import { z } from 'zod';
import { defined } from '@storywarden/shared/testing';
import { compileJsonSchema, formatJsonSchemaErrors } from '@storywarden/shared/util';
import { loadSystemModule } from '../../infrastructure/system-module.loader';
import {
  idsByKind,
  moduleRoot,
  moduleUrl,
  recordData,
  recordSourceLocators,
  relationshipTargets
} from '../../testing/srd5e-basic';
import { builtInAdvancementProviders } from '../../testing/providers';

describe('srd5e-basic module', () => {
  it('loads portable SRD source metadata and the Fighter seed record', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
    const srdSource = system.compendium?.sources.sources.find(
      (source) => source.id === 'srd_5_2_1'
    );
    const fighter = system.compendium?.records.find(
      (record) => record.kind === 'class' && record.id === 'fighter'
    );

    expect(srdSource).toEqual({
      id: 'srd_5_2_1',
      title: 'SRD 5.2.1',
      locator: 'SRD-5.2.1/'
    });
    expect(fighter).toMatchObject({
      kind: 'class',
      id: 'fighter',
      name: 'Fighter',
      source: [
        {
          sourceId: 'srd_5_2_1',
          citation: 'SRD 5.2.1',
          locator: '03-classes/fighter.md'
        }
      ],
      data: {
        hitDie: 'd10',
        primaryAbility: ['strength', 'dexterity'],
        supportedLevels: {
          min: 1,
          max: 3
        }
      }
    });
  });

  it('ships required srd5e-basic rules sections and condition records', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);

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
      system.rules.every((rule) => rule.source.some((source) => source.sourceId === 'srd_5_2_1'))
    ).toBe(true);

    const conditions = system.compendium?.records
      .filter((record) => record.kind === 'condition')
      .map((record) => record.id)
      .sort();
    const mechanicallyAppliedConditions = system.compendium?.records
      .filter((record) => record.kind === 'condition')
      .filter(
        (record) =>
          typeof record.data === 'object' &&
          record.data !== null &&
          'appliedMechanically' in record.data &&
          record.data.appliedMechanically === true
      )
      .map((record) => record.id)
      .sort();
    const effectIds = new Set(system.effects.effects.map((effect) => effect.id));
    const conditionRuntimeEffectIds = system.compendium?.records
      .filter((record) => record.kind === 'condition')
      .map((record) => (record.data as Record<string, unknown>).runtimeEffectId)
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
    expect(mechanicallyAppliedConditions).toEqual([]);
    expect(conditionRuntimeEffectIds?.every((effectId) => effectIds.has(effectId as string))).toBe(
      true
    );
    expect(system.rules.find((rule) => rule.id === 'conditions')?.source[0]?.locator).toBe(
      '08-rules-glossary.md#condition'
    );
  });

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
    const leaked =
      loadSystemModule(moduleUrl, builtInAdvancementProviders)
        .compendium?.records.map((record) => record.id)
        .filter((id) => forbiddenIds.has(id)) ?? [];

    expect(leaked).toEqual([]);
  });

  it('gives Magic Initiate records a spell selection scope instead of a spell list', () => {
    const clericInitiate = recordData('feat', 'magic_initiate_cleric');
    const wizardInitiate = recordData('feat', 'magic_initiate_wizard');

    expect(clericInitiate).not.toHaveProperty('spellList');
    expect(wizardInitiate).not.toHaveProperty('spellList');
    expect(clericInitiate).toMatchObject({
      selectionScope: 'phase1_cleric_spell_subset'
    });
    expect(wizardInitiate).toMatchObject({
      selectionScope: 'sage_wizard_origin_appendix'
    });
  });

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

  it('uses internal item ids for creature gear entries', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
    const itemIds = new Set(idsByKind('item'));
    const unresolvedGear =
      system.compendium?.records
        .filter((record) => record.kind === 'creature')
        .flatMap((record) => {
          const data = record.data as { gear?: unknown };
          const gear = Array.isArray(data.gear) ? data.gear : [];

          return gear
            .filter(
              (itemId): itemId is string => typeof itemId === 'string' && !itemIds.has(itemId)
            )
            .map((itemId) => `${record.id}:${itemId}`);
        })
        .sort() ?? [];

    expect(unresolvedGear).toEqual([]);
  });

  it('keys creature skills by skill id, and names each attack action by the weapon it uses or an id of its own', () => {
    const creatureSchema = z.looseObject({
      skills: z.record(z.string(), z.int()).default({}),
      gear: z.array(z.string()).default([]),
      actions: z.array(
        z.looseObject({
          id: z.string().optional(),
          name: z.string(),
          attackBonus: z.int().optional()
        })
      )
    });
    const records = loadSystemModule(moduleUrl, builtInAdvancementProviders).compendium?.records;
    const skillIds = new Set(idsByKind('skill'));
    const itemIdsByName = new Map(
      records?.filter((record) => record.kind === 'item').map((record) => [record.name, record.id])
    );
    const problems =
      records
        ?.filter((record) => record.kind === 'creature')
        .flatMap((record) => {
          const creature = creatureSchema.parse(record.data);
          const actionIds = creature.actions.flatMap((action) => (action.id ? [action.id] : []));
          // An attack with a weapon of the creature's gear takes the weapon's item id; any other
          // attack, such as a bite, an id of its own.
          const attackProblems = creature.actions
            .filter((action) => action.attackBonus !== undefined)
            .flatMap((action) => {
              const itemId = itemIdsByName.get(action.name);
              const weaponId = itemId && creature.gear.includes(itemId) ? itemId : undefined;

              if (weaponId && action.id !== weaponId) {
                return [`${record.id}: ${action.name} is not ${weaponId}`];
              }

              return action.id ? [] : [`${record.id}: ${action.name} has no id`];
            });

          return [
            ...Object.keys(creature.skills)
              .filter((skillId) => !skillIds.has(skillId))
              .map((skillId) => `${record.id}: no skill ${skillId}`),
            ...attackProblems,
            ...actionIds
              .filter((actionId, index) => actionIds.indexOf(actionId) !== index)
              .map((actionId) => `${record.id}: two actions ${actionId}`)
          ];
        })
        .sort() ?? [];

    expect(problems).toEqual([]);
  });

  it('refuses, by the creature schema, an attack action without an id and a skill keyed by its name', () => {
    // The compendium loader validates each creature record's data with this schema.
    const validate = compileJsonSchema(
      YAML.parse(
        fs.readFileSync(path.join(moduleRoot, 'compendium/schema/creature.schema.yaml'), 'utf8')
      )
    );
    const errorsOf = (data: Record<string, unknown>) =>
      validate(data) ? [] : formatJsonSchemaErrors(validate.errors).split('; ');
    const goblin = defined(recordData('creature', 'goblin_warrior'), 'goblin_warrior');
    const scimitar = { name: 'Scimitar', attackBonus: 4, summary: 'Melee weapon attack.' };

    expect(errorsOf(goblin)).toEqual([]);
    expect(errorsOf({ ...goblin, actions: [scimitar] })).toEqual([
      '/actions/0 must have property id when property attackBonus is present'
    ]);
    expect(
      errorsOf({ ...goblin, actions: [{ name: 'Multiattack', summary: 'Two attacks.' }] })
    ).toEqual([]);
    expect(errorsOf({ ...goblin, skills: { Stealth: 6 } })).toContain(
      '/skills must match pattern "^[a-z][a-z_]*$"'
    );
  });

  it('links poison-immune undead creatures to the Poisoned condition', () => {
    expect(relationshipTargets('creature', 'skeleton', 'references_condition')).toContain(
      'condition:poisoned'
    );
    expect(relationshipTargets('creature', 'zombie', 'references_condition')).toContain(
      'condition:poisoned'
    );
  });

  it("sources Hunter's Kit from the SRD Soldier origin equipment", () => {
    expect(recordSourceLocators('item', 'hunters_kit')).toEqual([
      '04-character-origins.md#soldier'
    ]);
  });

  it('keeps Sage Wizard-origin spells separate from Wizard class support', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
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

  it('exposes spell-side availability for spell_use recipe traversal', () => {
    expect(relationshipTargets('spell', 'bless', 'available_to')).toEqual([
      'class:cleric',
      'feat:magic_initiate_cleric'
    ]);
    expect(relationshipTargets('spell', 'mage_hand', 'available_to')).toEqual([
      'feat:magic_initiate_wizard'
    ]);
    expect(relationshipTargets('spell', 'mage_hand', 'available_to')).not.toContain('class:wizard');
    expect(relationshipTargets('spell', 'detect_magic', 'available_to')).toEqual([
      'class:cleric',
      'feat:magic_initiate_cleric',
      'feat:magic_initiate_wizard'
    ]);
  });

  it('links Life Domain spells to shipped spell record ids', () => {
    const lifeDomainSpells = recordData('feature', 'life_domain_spells');

    expect(lifeDomainSpells).not.toHaveProperty('alwaysPreparedSpellNames');
    expect(lifeDomainSpells).toMatchObject({
      alwaysPreparedSpellIds: ['aid', 'bless', 'cure_wounds', 'lesser_restoration']
    });
  });

  it('captures Dwarf Darkvision as species metadata without adding an unplanned feature', () => {
    const dwarf = recordData('species', 'dwarf');

    expect(dwarf).toMatchObject({
      senses: [{ type: 'Darkvision', rangeFeet: 120 }]
    });
    expect(idsByKind('feature')).not.toContain('dwarven_darkvision');
  });
});
