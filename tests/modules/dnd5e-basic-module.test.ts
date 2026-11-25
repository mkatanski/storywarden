import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { describe, expect, it } from 'vitest';
import { dnd5eSrdV1Provider } from '../../src/advancement-derived-state/providers/dnd5e-srd-v1.js';
import { getPointer } from '../../src/characters/json-pointer.js';
import { createCharacterCreationService } from '../../src/characters/creation-service.js';
import { createCharacterSchemaValidator } from '../../src/characters/schema-validator.js';
import { createCharacterStateProjectionService } from '../../src/character-state/projection-service.js';
import type { RuntimeSubjectResourceStateRow } from '../../src/db/repositories/runtime-subject-resource-repository.js';
import { loadModuleExampleEntries, runModuleExamples } from '../../src/modules/examples.js';
import { loadSystemModule } from '../../src/modules/module-loader.js';
import { createResolutionService } from '../../src/resolution/service.js';
import type { RuntimeSubjectRef } from '../../src/runtime-subjects/types.js';
import { defined } from '../support/defined.js';

const moduleUrl = new URL('../../systems/dnd5e-basic/1.0.0/', import.meta.url);
const promptsRoot = fileURLToPath(
  new URL('../../systems/dnd5e-basic/1.0.0/prompts', import.meta.url)
);
const moduleRoot = fileURLToPath(moduleUrl);
const examplesRoot = path.join(moduleRoot, 'examples');

function readStarterTemplate(fileName: string) {
  return YAML.parse(
    fs.readFileSync(path.join(moduleRoot, 'templates', 'characters', fileName), 'utf8')
  ) as Record<string, unknown>;
}

function templateFileNames(charactersRoot: string) {
  return fs
    .readdirSync(charactersRoot)
    .filter((fileName) => fileName.endsWith('.yaml'))
    .sort();
}

function idsByKind(kind: string) {
  return (
    loadSystemModule(moduleUrl)
      .compendium?.records.filter((record) => record.kind === kind)
      .map((record) => record.id)
      .sort() ?? []
  );
}

function recordIdsByKind(kind: string) {
  return new Set(idsByKind(kind));
}

function templateWith(input: {
  className?: string;
  level?: number;
  subclassName?: string;
  subclassSelectionId?: string;
}) {
  const template = readStarterTemplate('ironvale-fighter.yaml');
  const identity = { ...(template.identity as Record<string, unknown>) };
  const mechanics = { ...(template.mechanics as Record<string, unknown>) };
  const advancement = {
    ...(mechanics.advancement as Record<string, unknown>),
    tracks: [
      {
        trackId: 'class_progression',
        rank: input.level ?? mechanics.level,
        selections:
          input.subclassSelectionId === undefined
            ? []
            : [{ kind: 'subclass', id: input.subclassSelectionId }],
        breakpointIds: []
      }
    ]
  };

  if (input.className) {
    identity.className = input.className;
  }

  if (input.subclassName === undefined) {
    delete identity.subclassName;
  } else {
    identity.subclassName = input.subclassName;
  }

  if (input.level) {
    mechanics.level = input.level;
  }

  mechanics.advancement = advancement;

  return {
    ...template,
    identity,
    mechanics
  };
}

function recordData(kind: string, id: string) {
  return loadSystemModule(moduleUrl).compendium?.records.find(
    (record) => record.kind === kind && record.id === id
  )?.data as Record<string, unknown> | undefined;
}

function recordSourceLocators(kind: string, id: string) {
  return (
    loadSystemModule(moduleUrl)
      .compendium?.records.find((record) => record.kind === kind && record.id === id)
      ?.source.map((source) => source.locator)
      .sort() ?? []
  );
}

function relationshipTargets(kind: string, id: string, relationshipKind: string) {
  return (
    loadSystemModule(moduleUrl)
      .compendium?.records.find((record) => record.kind === kind && record.id === id)
      ?.relationships.filter((relationship) => relationship.kind === relationshipKind)
      .map((relationship) => `${relationship.target.kind}:${relationship.target.id}`)
      .sort() ?? []
  );
}

function compileStarterDerivedCache(fileName: string) {
  const system = loadSystemModule(moduleUrl);
  const moduleSheet = readStarterTemplate(fileName);
  const className = (moduleSheet.identity as Record<string, unknown>).className;
  const compiled = dnd5eSrdV1Provider.compile({
    characterId: fileName,
    sheetVersion: 1,
    moduleSheet,
    config: defined(system.advancementDerivedActorState, 'advancementDerivedActorState').config,
    lookup: {
      resolveTrackRef: () => ({
        kind: 'class',
        id: className === 'Cleric' ? 'cleric' : 'fighter'
      }),
      resolveNumericScale: ({ scaleId, rank }) =>
        scaleId === 'proficiency_bonus' && rank >= 1 && rank <= 3 ? 2 : 0,
      resolveGrantedAccess: () => []
    }
  });

  return {
    moduleSheet,
    derivedCache: compiled.derivedCacheView
  };
}

function pointerTerms(
  profile: NonNullable<ReturnType<typeof loadSystemModule>['resolution']>['profiles'][number]
) {
  switch (profile.kind) {
    case 'check':
    case 'save':
      return [...profile.modifier.terms, ...(profile.passive?.terms ?? [])];
    case 'attack':
      return [
        ...profile.modifier.terms,
        {
          label: profile.target.label,
          source: profile.target.source,
          scope: profile.target.scope,
          path: profile.target.path,
          default: profile.target.default
        }
      ];
    case 'contest':
      return [
        ...profile.actorModifier.terms,
        ...profile.opponentModifier.terms,
        ...(profile.actorPassive?.terms ?? []),
        ...(profile.opponentPassive?.terms ?? [])
      ];
  }
}

function createMemoryResourceRepo() {
  const rows = new Map<string, RuntimeSubjectResourceStateRow>();

  function key(subject: RuntimeSubjectRef, resourceId: string) {
    return `${subject.kind}:${subject.id}:${resourceId}`;
  }

  return {
    get(subject: RuntimeSubjectRef, resourceId: string) {
      return rows.get(key(subject, resourceId)) ?? null;
    },
    upsert(row: {
      subject: RuntimeSubjectRef;
      resourceId: string;
      currentValue: number;
      maxValue: number;
      visibility: RuntimeSubjectResourceStateRow['visibility'];
    }) {
      rows.set(key(row.subject, row.resourceId), {
        ...row,
        createdAt: '1970-01-01T00:00:00.000Z',
        updatedAt: '1970-01-01T00:00:00.000Z'
      });
    },
    listBySubject(subject: RuntimeSubjectRef) {
      return [...rows.values()].filter(
        (row) => row.subject.kind === subject.kind && row.subject.id === subject.id
      );
    }
  };
}

describe('dnd5e-basic module', () => {
  it('loads the dnd5e-basic module skeleton', () => {
    const system = loadSystemModule(moduleUrl);

    expect(system.id).toBe('dnd5e-basic');
    expect(system.version).toBe('1.0.0');
    expect(system.displayName).toBe('D&D 5e Basic');
    expect(system.defaultLocale).toBe('en');
    expect(system.supportedLocales).toEqual(['en']);
    expect(system.promptsRoot).toBe(promptsRoot);
    expect(system.templates).toEqual({
      charactersRoot: path.join(moduleRoot, 'templates', 'characters')
    });
  });

  it('keeps implementation status language out of GM-facing prompt fragments', () => {
    for (const fragment of ['gm_contract.md', 'gm_narration.md', 'rules_rulings.md']) {
      const promptText = fs.readFileSync(path.join(moduleRoot, 'prompts', 'en', fragment), 'utf8');

      expect(promptText).not.toMatch(/\bskeleton\b/i);
      expect(promptText).not.toMatch(/\blight D&D\b/i);
      expect(promptText).not.toMatch(/\bnot a complete\b/i);
    }
  });

  it('validates only the approved bundled starter character templates', () => {
    const system = loadSystemModule(moduleUrl);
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
    const system = loadSystemModule(moduleUrl);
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
    const system = loadSystemModule(moduleUrl);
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
      ).toThrowError(/character sheet validation failed/i);
    }
  });

  it('rejects invalid class, subclass, and level combinations in character sheets', () => {
    const system = loadSystemModule(moduleUrl);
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
    ).toThrowError(/character sheet validation failed/i);
    expect(() =>
      validator.validate(
        templateWith({
          className: 'Cleric',
          level: 3,
          subclassName: 'Champion',
          subclassSelectionId: 'champion'
        })
      )
    ).toThrowError(/character sheet validation failed/i);
    expect(() =>
      validator.validate(
        templateWith({
          className: 'Fighter',
          level: 3,
          subclassName: 'Champion',
          subclassSelectionId: 'life_domain'
        })
      )
    ).toThrowError(/character sheet validation failed/i);
    expect(() =>
      validator.validate(
        templateWith({
          className: 'Fighter',
          level: 3
        })
      )
    ).toThrowError(/character sheet validation failed/i);
    expect(() =>
      validator.validate({
        ...mismatchedLevel,
        mechanics: mismatchedMechanics
      })
    ).toThrowError(/character sheet validation failed/i);
  });

  it('rejects level 1-2 prepared level 2 Cleric spells', () => {
    const system = loadSystemModule(moduleUrl);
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
    ).toThrowError(/character sheet validation failed/i);
  });

  it('starts a prompt-assisted character draft', async () => {
    const system = loadSystemModule(moduleUrl);
    const service = createCharacterCreationService({
      system,
      suggest: () => Promise.resolve({})
    });

    const draft = await service.startDraft({ seedPrompt: 'test' });

    expect(draft.currentStepId).toBe('class');
    expect(draft.nextPrompt).toBe('Choose Fighter or Cleric for this D&D Basic slice.');

    const afterClass = service.applyChoice({
      draft,
      stepId: 'class',
      optionId: 'fighter'
    });
    const afterLevel = service.applyChoice({
      draft: afterClass,
      stepId: 'level',
      optionId: 'level-1'
    });
    const afterSubclass = service.applyChoice({
      draft: afterLevel,
      stepId: 'subclass',
      optionId: 'no-subclass'
    });
    const afterSpecies = service.applyChoice({
      draft: afterSubclass,
      stepId: 'species',
      optionId: 'human'
    });
    const afterBackground = service.applyChoice({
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
    const system = loadSystemModule(moduleUrl);
    const service = createCharacterCreationService({
      system,
      suggest: () => Promise.resolve({})
    });

    const draft = await service.startDraft({ seedPrompt: 'test' });
    const afterClass = service.applyChoice({
      draft,
      stepId: 'class',
      optionId: 'cleric'
    });
    const afterLevel = service.applyChoice({
      draft: afterClass,
      stepId: 'level',
      optionId: 'level-1'
    });
    const afterSubclass = service.applyChoice({
      draft: afterLevel,
      stepId: 'subclass',
      optionId: 'no-subclass'
    });
    const afterSpecies = service.applyChoice({
      draft: afterSubclass,
      stepId: 'species',
      optionId: 'dwarf'
    });
    const finished = service.applyChoice({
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
        preparedSpells: ['bless', 'cure_wounds', 'guiding_bolt', 'shield_of_faith']
      }
    });
  });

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

  it('declares dnd5e-basic runtime mechanics definitions', () => {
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
    expect(system.resolution?.profiles.map((profile) => profile.id).sort()).toEqual([
      'ability_check',
      'saving_throw',
      'spell_attack',
      'spell_save',
      'weapon_attack'
    ]);
    expect(system.cadence?.definitions.counters.map((counter) => counter.id)).toContain('round');
    expect(
      system.effects.effects.find((effect) => effect.id === 'concentration')?.duration
    ).toEqual({
      kind: 'indefinite'
    });
    expect(
      system.resolution?.profiles.find((profile) => profile.id === 'spell_save')
    ).toMatchObject({
      kind: 'contest',
      actorModifier: {
        terms: [
          {
            label: 'Caster fixed save DC marker',
            source: 'constant',
            value: 0
          }
        ]
      },
      actorPassive: {
        terms: [
          {
            source: 'derived_cache',
            scope: 'actor',
            path: '/spellcasting/spellSaveDc'
          }
        ]
      },
      opponentModifier: {
        terms: [
          {
            source: 'derived_cache',
            scope: 'opponent',
            path: '/saves/default/total'
          }
        ]
      },
      ties: 'opponent_wins'
    });
  });

  it('backs every dnd5e-basic resource and resolution pointer with starter derived cache numbers', () => {
    const system = loadSystemModule(moduleUrl);

    for (const fileName of ['ironvale-fighter.yaml', 'briarbridge-cleric.yaml']) {
      const actor = compileStarterDerivedCache(fileName);
      const opponent = compileStarterDerivedCache(
        fileName === 'ironvale-fighter.yaml' ? 'briarbridge-cleric.yaml' : 'ironvale-fighter.yaml'
      );

      for (const resource of system.resources.resources) {
        for (const source of [resource.initialValue, resource.maxValue]) {
          expect(source.kind, `${fileName} ${resource.id}`).toBe('character_pointer');

          if (source.kind === 'character_pointer') {
            const root = source.source === 'module_sheet' ? actor.moduleSheet : actor.derivedCache;
            expect(getPointer(root, source.path), `${fileName} ${resource.id}`).toEqual(
              expect.any(Number)
            );
          }
        }
      }

      for (const profile of system.resolution?.profiles ?? []) {
        for (const term of pointerTerms(profile)) {
          if (term.source === 'constant') {
            continue;
          }

          const subject = term.scope === 'actor' ? actor : opponent;
          const root = term.source === 'module_sheet' ? subject.moduleSheet : subject.derivedCache;
          expect(getPointer(root, term.path), `${fileName} ${profile.id} ${term.path}`).toEqual(
            expect.any(Number)
          );
        }
      }
    }
  });

  it('keeps generic ability check and saving throw profile defaults neutral until ability selection exists', () => {
    const fighter = compileStarterDerivedCache('ironvale-fighter.yaml');
    const cleric = compileStarterDerivedCache('briarbridge-cleric.yaml');

    // The current generic profiles have no ability/save selector. Do not hide a
    // best-ability choice behind /checks/default or /saves/default.
    for (const { fileName, derivedCache } of [
      { fileName: 'ironvale-fighter.yaml', derivedCache: fighter.derivedCache },
      { fileName: 'briarbridge-cleric.yaml', derivedCache: cleric.derivedCache }
    ]) {
      expect(getPointer(derivedCache, '/checks/default/total'), fileName).toBe(0);
      expect(getPointer(derivedCache, '/saves/default/total'), fileName).toBe(0);
    }
  });

  it('reconciles starter resources from non-zero derived cache maxima where supported', () => {
    const system = loadSystemModule(moduleUrl);
    const effectRepo = {
      listActiveBySubject: () => []
    };

    for (const [fileName, expected] of [
      [
        'ironvale-fighter.yaml',
        {
          hit_points: 28,
          hit_dice: 3,
          second_wind: 2,
          action_surge: 1
        }
      ],
      [
        'briarbridge-cleric.yaml',
        {
          hit_points: 27,
          hit_dice: 3,
          channel_divinity: 2,
          spell_slot_1: 4,
          spell_slot_2: 2
        }
      ]
    ] as const) {
      const resourceRepo = createMemoryResourceRepo();
      const compiled = compileStarterDerivedCache(fileName);
      const projection = createCharacterStateProjectionService({
        resourceRepo,
        effectRepo,
        resources: system.resources,
        effects: system.effects
      });

      projection.reconcileCharacterState({
        character: {
          id: fileName,
          campaignId: 'campaign_1',
          systemModuleId: 'dnd5e-basic',
          systemModuleVersion: '1.0.0',
          kind: 'pc',
          sheetVersion: 1,
          moduleSheet: compiled.moduleSheet,
          derivedCache: compiled.derivedCache
        },
        trigger: 'imported'
      });

      const resources = new Map(
        resourceRepo
          .listBySubject({ kind: 'character', id: fileName })
          .map((resource) => [resource.resourceId, resource])
      );

      for (const [resourceId, maxValue] of Object.entries(expected)) {
        expect(resources.get(resourceId)?.maxValue, `${fileName} ${resourceId}`).toBe(maxValue);
      }
    }
  });

  it('models spell_save as caster passive DC against a target rolled save', () => {
    const system = loadSystemModule(moduleUrl);
    const cleric = compileStarterDerivedCache('briarbridge-cleric.yaml');
    const fighter = compileStarterDerivedCache('ironvale-fighter.yaml');
    const service = createResolutionService({
      profiles: system.resolution?.profiles ?? [],
      getSubject(subject) {
        if (subject.id === 'cleric') {
          return cleric;
        }

        if (subject.id === 'fighter') {
          return fighter;
        }

        return null;
      }
    });

    const result = service.resolveContest({
      profileId: 'spell_save',
      actorSubject: {
        kind: 'character',
        id: 'cleric'
      },
      opponentSubject: {
        kind: 'character',
        id: 'fighter'
      },
      actor: {
        source: 'passive',
        reasonCode: 'spell_save_dc'
      },
      opponent: {
        source: 'rolled',
        seed: 123
      }
    });

    expect(result.sourceOfResolution).toBe('passive');
    expect(result.total).toBe(13);
    expect(result.rolls).toHaveLength(1);
    expect(result.modifiers).toEqual([
      {
        label: 'Spell save DC',
        value: 13,
        source: 'derived_cache'
      }
    ]);
    expect(result.opponentModifiers).toEqual([
      {
        label: 'Saving throw total',
        value: 0,
        source: 'derived_cache'
      }
    ]);
    expect(result.target).toMatchObject({
      kind: 'opposed_total',
      participant: 'opponent'
    });
  });

  it('loads portable SRD source metadata and the Fighter seed record', () => {
    const system = loadSystemModule(moduleUrl);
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
        primaryAbility: ['Strength', 'Dexterity'],
        supportedLevels: {
          min: 1,
          max: 3
        }
      }
    });
  });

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
      loadSystemModule(moduleUrl)
        .compendium?.records.map((record) => record.id)
        .filter((id) => forbiddenIds.has(id)) ?? [];

    expect(leaked).toEqual([]);
  });

  it('bounds Magic Initiate records to Phase 1 spell-selection scopes', () => {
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
    const system = loadSystemModule(moduleUrl);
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

  it('loads and runs the dnd5e-basic authoring-only YAML examples', async () => {
    const system = loadSystemModule(moduleUrl);
    const entries = loadModuleExampleEntries(examplesRoot);

    expect(entries.map((entry) => (entry.ok ? entry.value.id : entry.fileName)).sort()).toEqual([
      'channel_divinity_turn_undead',
      'cleric_guiding_bolt',
      'fighter_attack',
      'goblin_encounter',
      'short_rest_recovery',
      'undead_encounter'
    ]);
    expect(entries.every((entry) => entry.ok)).toBe(true);

    const examples = entries.flatMap((entry) => (entry.ok ? [entry.value] : []));
    const guidingBolt = examples.find((example) => example.id === 'cleric_guiding_bolt');
    const turnUndead = examples.find((example) => example.id === 'channel_divinity_turn_undead');

    expect(guidingBolt).toMatchObject({
      kind: 'resolution',
      request: {
        method: 'attack',
        payload: {
          profileId: 'spell_attack',
          actorSubject: { kind: 'character', id: 'elian_voss' },
          actor: { source: 'rolled' },
          opponentSubject: { kind: 'character', id: 'skeleton' }
        }
      }
    });
    expect(turnUndead).toMatchObject({
      kind: 'effect',
      request: {
        method: 'apply',
        payload: {
          characterId: 'skeleton',
          effectId: 'frightened',
          reasonCode: 'turn_undead_tracking_only'
        }
      }
    });

    const results = await runModuleExamples(system, examplesRoot, examples);

    expect(
      results.every((result) => result.ok),
      JSON.stringify(results, null, 2)
    ).toBe(true);
  });

  it('ships the Shrine Below Briarbridge as authoring proof material, not runtime data', () => {
    const proofPath = path.join(examplesRoot, 'the-shrine-below-briarbridge.md');
    const proof = fs.readFileSync(proofPath, 'utf8');

    expect(proof).toContain('authoring/proof material');
    expect(proof).toContain('not runtime campaign data');
  });
});
