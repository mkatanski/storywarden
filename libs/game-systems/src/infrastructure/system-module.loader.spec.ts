import { realpathSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Ajv } from 'ajv';
import YAML from 'yaml';
import { describe, it } from 'vitest';
import { defined } from '../../support/defined.js';
import { expect } from '../../support/expect.js';
import { loadPinnedSystemModule, loadSystemModule } from '#domains/game-system/module-loader.js';
import { assertContainedSegments } from '#domains/game-system/module-root.js';
import { REPO_SYSTEMS_ROOT } from '../../support/systems-root.js';
import { createModuleRoot, writeCadenceDefinitions } from './support/module-loader-fixtures.js';
import { builtInAdvancementProviders } from '#use-cases/scopes/advancement-providers.js';

describe('loadSystemModule', () => {
  it('loads a declarative module with prompt roots and rules text', () => {
    const system = loadSystemModule(
      new URL('../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );

    expect(system.id).toBe('example-fantasy');
    expect(system.version).toBe('0.2.0');
    expect(system.defaultLocale).toBe('en');
    expect(system.promptsRoot).toBe(
      fileURLToPath(new URL('../../../systems/example-fantasy/0.2.0/prompts', import.meta.url))
    );
    expect(system.rules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'ability_checks',
          title: 'Ability Checks'
        })
      ])
    );
    expect(system.templates).toEqual({
      charactersRoot: expect.stringContaining('templates/characters')
    });
  });

  it('loads character schema mappings and creation metadata', () => {
    const system = loadSystemModule(
      new URL('../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );

    expect(system.character).toEqual({
      schemaPath: expect.stringContaining('schema/character.yaml'),
      creationPath: expect.stringContaining('creation/character.yaml'),
      mappings: {
        displayName: '/identity/name',
        summary: ['/identity/archetype', '/narrative/origin'],
        primaryTraits: ['/mechanics/core'],
        resourcePaths: {}
      }
    });
  });

  it('loads resource, effect, and recovery definitions from the module', () => {
    const system = loadSystemModule(
      new URL('../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );

    expect(system.resources.resources).toEqual([
      {
        id: 'stamina',
        visibility: 'public',
        initialValue: {
          kind: 'fixed',
          value: 6
        },
        maxValue: {
          kind: 'fixed',
          value: 6
        }
      }
    ]);
    expect(system.resources.recoveries).toEqual([
      {
        id: 'breather',
        requirements: {
          minimumElapsed: {
            unit: 'minute',
            amount: 10
          },
          interruptionsInvalidate: true
        },
        resourceChanges: [
          {
            resourceId: 'stamina',
            mode: 'restore_to_max'
          }
        ],
        effectChanges: []
      }
    ]);
    expect(system.effects.effects).toEqual([
      {
        id: 'watchful_focus',
        visibility: 'public',
        exclusiveSlotKey: 'focus',
        exclusiveBehavior: 'supersede',
        duration: {
          kind: 'step_count',
          counter: 'round',
          amount: 10
        }
      }
    ]);
  });

  it('loads optional cadence definitions from the system module', () => {
    const system = loadSystemModule(
      new URL('../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );

    expect(system.cadence).toEqual({
      definitionsPath: expect.stringContaining('cadence/definitions.yaml'),
      definitions: {
        initiative: {
          mode: 'manual',
          ties: 'stable'
        },
        counters: [{ id: 'round' }],
        actionSlots: [
          { id: 'main', refreshOn: ['turn_started'] },
          { id: 'response', refreshOn: ['round_advanced'] }
        ],
        travelPaces: [{ id: 'steady' }, { id: 'cautious' }],
        restKinds: [
          {
            id: 'breather',
            completionRecoveries: ['breather']
          }
        ]
      }
    });
  });

  it('loads optional narrative kind definitions from the system module', () => {
    const system = loadSystemModule(
      new URL('../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );

    expect(system.narrative).toEqual({
      definitionsPath: expect.stringContaining('narrative/definitions.yaml'),
      definitions: expect.objectContaining({
        relationshipKinds: [
          expect.objectContaining({
            id: 'trust'
          })
        ],
        consequenceKinds: [
          expect.objectContaining({
            id: 'favor_owed'
          })
        ],
        detailSchemas: {
          favor_owed: expect.objectContaining({
            type: 'object'
          })
        },
        threadKinds: [
          expect.objectContaining({
            id: 'unresolved_debt'
          })
        ]
      })
    });
  });

  it('rejects invalid narrative definition documents before loading the module', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraNarrativeLines: [
        'relationshipKinds:',
        '  - id: broken',
        '    sourceKinds: [character]',
        '    targetKinds: [npc]',
        '    directional: true',
        '    defaultVisibility: public',
        '    allowVisibilityOverride: true',
        '    allowedVisibilityOverrides: [gm_hidden]'
      ]
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/Only one visibility override mechanism may be declared/);
  });

  it('loads modules with empty runtime resource and effect definition collections', () => {
    const moduleRoot = createModuleRoot({
      resourcesDocumentLines: ['resources: []', 'recoveries: []'],
      effectsDocumentLines: ['effects: []']
    });

    const system = loadSystemModule(
      pathToFileURL(moduleRoot + path.sep),
      builtInAdvancementProviders
    );

    expect(system.resources).toEqual({
      resources: [],
      recoveries: []
    });
    expect(system.effects).toEqual({
      effects: []
    });
  });

  it('loads optional resolution profiles from the system module', () => {
    const system = loadSystemModule(
      new URL('../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );

    expect(system.resolution).toEqual({
      profilesPath: expect.stringContaining('resolution/profiles.yaml'),
      profiles: expect.arrayContaining([
        expect.objectContaining({
          id: 'stealth',
          kind: 'check'
        }),
        expect.objectContaining({
          id: 'longsword_attack',
          kind: 'attack'
        }),
        expect.objectContaining({
          id: 'grapple_contest',
          kind: 'contest',
          ties: 'opponent_wins'
        })
      ])
    });
  });

  it('validates the example library character against the example schema', () => {
    const system = loadSystemModule(
      new URL('../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const ajv = new Ajv({ allErrors: true, strict: true });
    const schema: unknown = YAML.parse(readFileSync(system.character.schemaPath, 'utf8'));
    if (typeof schema !== 'object' || schema === null) {
      throw new Error('Expected the example character schema to be a YAML mapping');
    }
    const validate = ajv.compile(schema);
    const libraryCharacterPath = path.join(
      defined(system.templates, 'example-fantasy templates').charactersRoot,
      'apprentice-scout.yaml'
    );
    const libraryCharacter: unknown = YAML.parse(readFileSync(libraryCharacterPath, 'utf8'));

    expect(validate(libraryCharacter)).toBe(true);
    expect(validate.errors).toBeNull();
  });

  it('loads optional system-owned template roots from the module manifest', () => {
    const moduleRoot = createModuleRoot({
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - entity_instantiation',
        'cadence:',
        '  definitions: cadence/definitions.yaml',
        'templates:',
        '  characters: templates/characters'
      ]
    });
    writeCadenceDefinitions(moduleRoot, [
      'initiative:',
      '  mode: manual',
      '  ties: stable',
      'counters:',
      '  - id: round',
      'actionSlots: []',
      'travelPaces: []',
      'restKinds: []'
    ]);

    const system = loadSystemModule(
      pathToFileURL(moduleRoot + path.sep),
      builtInAdvancementProviders
    );

    expect(system.templates).toEqual({
      charactersRoot: realpathSync(path.join(moduleRoot, 'templates', 'characters'))
    });
    expect(system.capabilities).toEqual({
      families: ['entity_instantiation']
    });
  });
});

describe('pinned system module helpers', () => {
  it('rejects escaping segments lexically without resolving the target', () => {
    expect(() => {
      assertContainedSegments(REPO_SYSTEMS_ROOT, '..', 'x');
    }).toThrow(/escapes systems root/);
    expect(() => {
      assertContainedSegments(REPO_SYSTEMS_ROOT, 'missing-system', '1.0.0');
    }).not.toThrow();
  });

  it('loads a pinned module by id and version', () => {
    const system = loadPinnedSystemModule(
      REPO_SYSTEMS_ROOT,
      'example-fantasy',
      '0.2.0',
      builtInAdvancementProviders
    );

    expect(system.id).toBe('example-fantasy');
    expect(system.version).toBe('0.2.0');
  });

  it('refuses a pinned module outside the systems root', () => {
    expect(() =>
      loadPinnedSystemModule(REPO_SYSTEMS_ROOT, '..', 'src', builtInAdvancementProviders)
    ).toThrow(/escapes systems root/);
  });
});
