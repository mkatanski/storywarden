import { describe, expect, it } from 'vitest';
import {
  charactersCampaign,
  ModuleCharacterCreation,
  StaticCharactersSystemSource
} from '@storywarden/characters/testing';
import { createCharacterSchemaValidator, type CharactersSystem } from '@storywarden/characters';
import { loadSystemModule } from '../../infrastructure/system-module.loader';
import { defined } from '@storywarden/shared/testing';
import {
  moduleUrl,
  readStarterTemplate,
  recordIdsByKind,
  templateFileNames,
  templateWith
} from '../../testing/srd5e-basic';
import { builtInAdvancementProviders } from '../../testing/providers';

const campaign = charactersCampaign('cmp_1', {
  system: { systemModuleId: 'srd5e-basic', systemModuleVersion: '1.0.0' }
});

/** The creation rules over the character schema and creation config of `system`. */
function creationServiceFor(system: CharactersSystem) {
  const systems = new StaticCharactersSystemSource(system);

  return new ModuleCharacterCreation(systems);
}

describe('srd5e-basic module', () => {
  it('validates only the approved bundled starter character templates', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
    const validator = createCharacterSchemaValidator(system.character.schemaPath);
    const charactersRoot = system.templates?.charactersRoot;

    expect(charactersRoot).toBeDefined();
    expect(templateFileNames(defined(charactersRoot, 'charactersRoot'))).toEqual([
      'briarbridge-cleric.yaml',
      'ironvale-fighter.yaml'
    ]);

    for (const fileName of templateFileNames(defined(charactersRoot, 'charactersRoot'))) {
      expect(() => validator.validate(readStarterTemplate(fileName))).not.toThrow();
    }
  });

  it('resolves bundled starter template references to shipped compendium records', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
    const charactersRoot = system.templates?.charactersRoot;
    const itemIds = recordIdsByKind('item');
    const spellIds = recordIdsByKind('spell');
    const subclassIds = recordIdsByKind('subclass');

    expect(charactersRoot).toBeDefined();

    for (const fileName of templateFileNames(defined(charactersRoot, 'charactersRoot'))) {
      const template = readStarterTemplate(fileName);
      const mechanics = template.mechanics as Record<string, unknown>;
      const equipped = mechanics.equipped as Record<string, unknown>;
      const itemRefs = [
        equipped.armor,
        equipped.shield,
        ...((equipped.weapons as string[] | undefined) ?? [])
      ].filter((itemId): itemId is string => typeof itemId === 'string');

      for (const itemId of itemRefs) {
        expect(itemIds.has(itemId), `${fileName} missing item ${itemId}`).toBe(true);
      }

      for (const spellId of (mechanics.preparedSpells as string[] | undefined) ?? []) {
        expect(spellIds.has(spellId), `${fileName} missing spell ${spellId}`).toBe(true);
      }

      const advancement = mechanics.advancement as Record<string, unknown>;
      const tracks = advancement.tracks as Array<Record<string, unknown>>;
      const selections = tracks.flatMap(
        (track) => (track.selections as Array<Record<string, unknown>> | undefined) ?? []
      );

      for (const selection of selections.filter((entry) => entry.kind === 'subclass')) {
        expect(
          subclassIds.has(selection.id as string),
          `${fileName} missing subclass ${String(selection.id)}`
        ).toBe(true);
      }
    }
  });

  it('rejects deferred player classes in character sheets', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
    const validator = createCharacterSchemaValidator(system.character.schemaPath);
    const template = readStarterTemplate('ironvale-fighter.yaml');

    for (const className of ['Wizard', 'Rogue']) {
      expect(() =>
        validator.validate({
          ...template,
          identity: {
            ...(template.identity as Record<string, unknown>),
            className
          }
        })
      ).toThrow(/character sheet validation failed/i);
    }
  });

  it('rejects invalid class, subclass, and level combinations in character sheets', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
    const validator = createCharacterSchemaValidator(system.character.schemaPath);
    const mismatchedLevel = readStarterTemplate('ironvale-fighter.yaml');
    const mismatchedMechanics = {
      ...(mismatchedLevel.mechanics as Record<string, unknown>),
      level: 1
    };

    expect(() =>
      validator.validate(
        templateWith({
          className: 'Fighter',
          level: 1,
          subclassName: 'Life Domain',
          subclassSelectionId: 'life_domain'
        })
      )
    ).toThrow(/character sheet validation failed/i);
    expect(() =>
      validator.validate(
        templateWith({
          className: 'Cleric',
          level: 3,
          subclassName: 'Champion',
          subclassSelectionId: 'champion'
        })
      )
    ).toThrow(/character sheet validation failed/i);
    expect(() =>
      validator.validate(
        templateWith({
          className: 'Fighter',
          level: 3,
          subclassName: 'Champion',
          subclassSelectionId: 'life_domain'
        })
      )
    ).toThrow(/character sheet validation failed/i);
    expect(() =>
      validator.validate(
        templateWith({
          className: 'Fighter',
          level: 3
        })
      )
    ).toThrow(/character sheet validation failed/i);
    expect(() =>
      validator.validate({
        ...mismatchedLevel,
        mechanics: mismatchedMechanics
      })
    ).toThrow(/character sheet validation failed/i);
  });

  it("rejects skill proficiencies outside the class's list or the background's pair", () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
    const validator = createCharacterSchemaValidator(system.character.schemaPath);
    const fighter = readStarterTemplate('ironvale-fighter.yaml');
    const withSkills = (skillProficiencies: unknown) => ({
      ...fighter,
      mechanics: { ...(fighter.mechanics as Record<string, unknown>), skillProficiencies }
    });
    const soldierSkills = ['athletics', 'intimidation'];

    expect(() =>
      validator.validate(
        withSkills({ class: ['acrobatics', 'history'], background: soldierSkills })
      )
    ).not.toThrow();
    // Religion is a Cleric skill, not a Fighter one.
    expect(() =>
      validator.validate(withSkills({ class: ['religion', 'history'], background: soldierSkills }))
    ).toThrow(/character sheet validation failed/i);
    // A Soldier's background gives Athletics and Intimidation, not Stealth.
    expect(() =>
      validator.validate(
        withSkills({ class: ['perception', 'survival'], background: ['athletics', 'stealth'] })
      )
    ).toThrow(/character sheet validation failed/i);
    // The class gives two skills, and the background's pair is not optional once it is chosen.
    expect(() =>
      validator.validate(withSkills({ class: ['perception'], background: soldierSkills }))
    ).toThrow(/character sheet validation failed/i);
    expect(() => validator.validate(withSkills({ class: ['perception', 'survival'] }))).toThrow(
      /character sheet validation failed/i
    );
  });

  it('rejects level 1-2 prepared level 2 Cleric spells', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
    const validator = createCharacterSchemaValidator(system.character.schemaPath);
    const cleric = readStarterTemplate('briarbridge-cleric.yaml');
    const mechanics = cleric.mechanics as Record<string, unknown>;
    const levelOneIdentity = { ...(cleric.identity as Record<string, unknown>) };

    delete levelOneIdentity.subclassName;

    expect(() =>
      validator.validate({
        ...cleric,
        identity: levelOneIdentity,
        mechanics: {
          ...mechanics,
          level: 1,
          advancement: {
            tracks: [
              {
                trackId: 'class_progression',
                rank: 1,
                selections: [],
                breakpointIds: []
              }
            ]
          },
          preparedSpells: ['bless', 'aid']
        }
      })
    ).toThrow(/character sheet validation failed/i);
  });

  it('starts a prompt-assisted character draft', async () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
    const service = creationServiceFor(system);

    const draft = await service.startDraft(campaign, {
      seedPrompt: 'test',
      suggest: () => Promise.resolve({})
    });

    expect(draft.currentStepId).toBe('class');
    expect(draft.nextPrompt).toBe('Choose Fighter or Cleric for this 5e SRD Basic slice.');

    const afterClass = service.applyChoice(campaign, {
      draft,
      stepId: 'class',
      optionId: 'fighter'
    });
    const afterLevel = service.applyChoice(campaign, {
      draft: afterClass,
      stepId: 'level',
      optionId: 'level-1'
    });
    const afterSubclass = service.applyChoice(campaign, {
      draft: afterLevel,
      stepId: 'subclass',
      optionId: 'no-subclass'
    });
    const afterSpecies = service.applyChoice(campaign, {
      draft: afterSubclass,
      stepId: 'species',
      optionId: 'human'
    });
    const afterBackground = service.applyChoice(campaign, {
      draft: afterSpecies,
      stepId: 'background',
      optionId: 'soldier'
    });
    const finished = afterBackground;

    expect(finished.currentStepId).toBeNull();
    expect(finished.sheet).toMatchObject({
      identity: {
        className: 'Fighter',
        species: 'Human',
        background: 'Soldier'
      },
      mechanics: {
        level: 1,
        proficiencyBonus: 2,
        skillProficiencies: {
          class: ['perception', 'survival'],
          background: ['athletics', 'intimidation']
        },
        advancement: {
          tracks: [
            {
              trackId: 'class_progression',
              rank: 1,
              selections: [],
              breakpointIds: []
            }
          ]
        }
      }
    });
  });

  it('creates level 1 Cleric drafts without level 2 prepared spells', async () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
    const service = creationServiceFor(system);

    const draft = await service.startDraft(campaign, {
      seedPrompt: 'test',
      suggest: () => Promise.resolve({})
    });
    const afterClass = service.applyChoice(campaign, {
      draft,
      stepId: 'class',
      optionId: 'cleric'
    });
    const afterLevel = service.applyChoice(campaign, {
      draft: afterClass,
      stepId: 'level',
      optionId: 'level-1'
    });
    const afterSubclass = service.applyChoice(campaign, {
      draft: afterLevel,
      stepId: 'subclass',
      optionId: 'no-subclass'
    });
    const afterSpecies = service.applyChoice(campaign, {
      draft: afterSubclass,
      stepId: 'species',
      optionId: 'dwarf'
    });
    const finished = service.applyChoice(campaign, {
      draft: afterSpecies,
      stepId: 'background',
      optionId: 'acolyte'
    });

    expect(finished.currentStepId).toBeNull();
    expect(finished.sheet).toMatchObject({
      identity: {
        className: 'Cleric',
        species: 'Dwarf',
        background: 'Acolyte'
      },
      mechanics: {
        level: 1,
        skillProficiencies: {
          class: ['medicine', 'persuasion'],
          background: ['insight', 'religion']
        },
        preparedSpells: ['bless', 'cure_wounds', 'guiding_bolt', 'shield_of_faith']
      }
    });
  });
});
