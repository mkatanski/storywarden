import {
  realpathSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Ajv } from 'ajv';
import YAML from 'yaml';
import { describe, expect, it } from 'vitest';
import { loadSystemModule } from '../../src/modules/module-loader.js';

function writeModuleFile(rootDir: string, lines: string[]) {
  writeFileSync(path.join(rootDir, 'module.yaml'), lines.join('\n'));
}

function createModuleRoot(options: {
  defaultLocale?: string;
  supportedLocales?: string[];
  extensionsMode?: string;
  rulesPaths?: string[];
  extraTopLevelLines?: string[];
  extraSchemaLines?: string[];
  extraCharacterLines?: string[];
  extraPromptsLines?: string[];
  extraExtensionsLines?: string[];
  extraNarrativeLines?: string[];
  ruleFileLines?: string[];
  characterSchemaLines?: string[];
  characterCreationLines?: string[];
  resourcesDocumentLines?: string[];
  effectsDocumentLines?: string[];
  omitSchemaFiles?: string[];
  omitCharacterMetadata?: boolean;
  omitPromptsRoot?: boolean;
  promptsRoot?: string;
} = {}) {
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-loader-'));
  const schemaDir = path.join(rootDir, 'schema');
  const creationDir = path.join(rootDir, 'creation');
  const rulesDir = path.join(rootDir, 'rules');
  const promptsDir = path.join(rootDir, 'prompts');
  const narrativeDir = path.join(rootDir, 'narrative');
  const templatesCharactersDir = path.join(rootDir, 'templates', 'characters');
  const schemaFiles = [
    'character.yaml',
    'resources.yaml',
    'effects.yaml'
  ];
  const resourcesDocumentLines = [
    ...(options.resourcesDocumentLines ?? [
      'resources:',
      '  - id: stamina',
      '    visibility: public',
      '    initialValue:',
      '      kind: fixed',
      '      value: 6',
      '    maxValue:',
      '      kind: fixed',
      '      value: 6',
      'recoveries:',
      '  - id: breather',
      '    requirements:',
      '      minimumElapsed:',
      '        unit: minute',
      '        amount: 10',
      '      interruptionsInvalidate: true',
      '    resourceChanges:',
      '      - resourceId: stamina',
      '        mode: restore_to_max'
    ])
  ];
  const effectsDocumentLines = [
    ...(options.effectsDocumentLines ?? [
      'effects:',
      '  - id: watchful_focus',
      '    visibility: public',
      '    exclusiveSlotKey: focus',
      '    exclusiveBehavior: supersede',
      '    duration:',
      '      kind: step_count',
      '      counter: round',
      '      amount: 10'
    ])
  ];
  const rulePaths = options.rulesPaths ?? ['rules/ability_checks.yaml'];
  const ruleFile = path.join(rulesDir, 'ability_checks.yaml');

  mkdirSync(schemaDir, { recursive: true });
  mkdirSync(creationDir, { recursive: true });
  mkdirSync(rulesDir, { recursive: true });

  if (!options.omitPromptsRoot) {
    mkdirSync(promptsDir, { recursive: true });
  }

  if (options.extraNarrativeLines) {
    mkdirSync(narrativeDir, { recursive: true });
    writeFileSync(
      path.join(narrativeDir, 'definitions.yaml'),
      options.extraNarrativeLines.join('\n')
    );
  }

  if (options.extraTopLevelLines?.some((line) => line.includes('templates:'))) {
    mkdirSync(templatesCharactersDir, { recursive: true });
    writeFileSync(
      path.join(templatesCharactersDir, 'starter.yaml'),
      [
        'identity:',
        '  name: Starter',
        '  archetype: Scout',
        'narrative:',
        '  origin: Village watch',
        'mechanics:',
        '  core:',
        '    focus: awareness'
      ].join('\n')
    );
  }

  for (const fileName of schemaFiles) {
    if (!options.omitSchemaFiles?.includes(fileName)) {
      writeFileSync(
        path.join(schemaDir, fileName),
        fileName === 'character.yaml'
          ? (
              options.characterSchemaLines ?? [
                'type: object',
                'required:',
                '  - identity',
                '  - narrative',
                '  - mechanics',
                'properties:',
                '  identity:',
                '    type: object',
                '    required:',
                '      - name',
                '      - archetype',
                '    properties:',
                '      name:',
                '        type: string',
                '        minLength: 1',
                '      archetype:',
                '        type: string',
                '        minLength: 1',
                '  narrative:',
                '    type: object',
                '    required:',
                '      - origin',
                '    properties:',
                '      origin:',
                '        type: string',
                '        minLength: 1',
                '  mechanics:',
                '    type: object',
                '    required:',
                '      - core',
                '    properties:',
                '      core:',
                '        type: object',
                '        additionalProperties: true'
              ]
            ).join('\n')
          : fileName === 'resources.yaml'
            ? resourcesDocumentLines.join('\n')
            : effectsDocumentLines.join('\n')
      );
    }
  }

  if (!options.omitCharacterMetadata) {
    writeFileSync(
      path.join(creationDir, 'character.yaml'),
      (
        options.characterCreationLines ?? [
          'type: prompt_assisted',
          'steps:',
          '  - id: archetype',
          '    prompt: Ask what kind of hero they want to be.',
          '    target: /identity/archetype'
        ]
      ).join('\n')
    );
  }

  writeFileSync(
    ruleFile,
    (
      options.ruleFileLines ?? [
        'id: ability_checks',
        'title: Ability Checks',
        'text: Roll when the outcome is uncertain.'
      ]
    ).join('\n')
  );

  writeModuleFile(rootDir, [
    'id: example-fantasy',
    'version: 0.2.0',
    'displayName: Example Fantasy',
    'engineVersion: 1',
    `defaultLocale: ${options.defaultLocale ?? 'en'}`,
    'supportedLocales:',
    ...((options.supportedLocales ?? ['en']).map((locale) => `  - ${locale}`)),
    'schema:',
    '  character: schema/character.yaml',
    '  resources: schema/resources.yaml',
    '  effects: schema/effects.yaml',
    ...(options.omitCharacterMetadata
      ? []
      : [
          'character:',
          '  creation: creation/character.yaml',
          '  mappings:',
          '    displayName: /identity/name',
          '    summary:',
          '      - /identity/archetype',
          '      - /narrative/origin',
          '    primaryTraits:',
          '      - /mechanics/core',
          ...(options.extraCharacterLines ?? [])
        ]),
    ...(options.extraSchemaLines ?? []),
    'rules:',
    ...rulePaths.map((rulePath) => `  - ${rulePath}`),
    'prompts:',
    `  root: ${options.promptsRoot ?? 'prompts'}`,
    ...(options.extraPromptsLines ?? []),
    ...(options.extraNarrativeLines
      ? [
          'narrative:',
          '  definitions: narrative/definitions.yaml'
        ]
      : []),
    'extensions:',
    `  mode: ${options.extensionsMode ?? 'declarative'}`,
    ...(options.extraExtensionsLines ?? []),
    ...(options.extraTopLevelLines ?? [])
  ]);

  return rootDir;
}

function writeResolutionProfiles(rootDir: string, lines: string[]) {
  const resolutionDir = path.join(rootDir, 'resolution');

  mkdirSync(resolutionDir, { recursive: true });
  writeFileSync(path.join(resolutionDir, 'profiles.yaml'), lines.join('\n'));
}

function writeCadenceDefinitions(rootDir: string, lines: string[]) {
  const cadenceDir = path.join(rootDir, 'cadence');

  mkdirSync(cadenceDir, { recursive: true });
  writeFileSync(path.join(cadenceDir, 'definitions.yaml'), lines.join('\n'));
}

describe('loadSystemModule', () => {
  it('loads a declarative module with prompt roots and rules text', () => {
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );

    expect(system.id).toBe('example-fantasy');
    expect(system.version).toBe('0.2.0');
    expect(system.defaultLocale).toBe('en');
    expect(system.promptsRoot).toBe(
      fileURLToPath(new URL('../../systems/example-fantasy/0.2.0/prompts', import.meta.url))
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
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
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
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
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
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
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
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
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

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /Only one visibility override mechanism may be declared/
    );
  });

  it('loads modules with empty runtime resource and effect definition collections', () => {
    const moduleRoot = createModuleRoot({
      resourcesDocumentLines: [
        'resources: []',
        'recoveries: []'
      ],
      effectsDocumentLines: ['effects: []']
    });

    const system = loadSystemModule(pathToFileURL(moduleRoot + path.sep));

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
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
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
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );
    const ajv = new Ajv({ allErrors: true, strict: true });
    const schema = YAML.parse(readFileSync(system.character.schemaPath, 'utf8'));
    const validate = ajv.compile(schema);
    const libraryCharacterPath = path.join(
      system.templates!.charactersRoot,
      'apprentice-scout.yaml'
    );
    const libraryCharacter = YAML.parse(readFileSync(libraryCharacterPath, 'utf8'));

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

    const system = loadSystemModule(pathToFileURL(moduleRoot + path.sep));

    expect(system.templates).toEqual({
      charactersRoot: realpathSync(path.join(moduleRoot, 'templates', 'characters'))
    });
    expect(system.capabilities).toEqual({
      families: ['entity_instantiation']
    });
  });

  it('loads explicit phase 1 capability family declarations from the module manifest', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - rules_compendium_access',
        '    - advancement_derived_actor_state',
        '    - owned_runtime_collections',
        '    - entity_instantiation'
      ]
    });

    const system = loadSystemModule(pathToFileURL(moduleRoot + path.sep));

    expect(system.capabilities).toEqual({
      families: [
        'rules_compendium_access',
        'advancement_derived_actor_state',
        'owned_runtime_collections',
        'entity_instantiation'
      ]
    });
  });

  it('rejects duplicate capability family declarations in the module manifest', () => {
    const moduleRoot = createModuleRoot({
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - rules_compendium_access',
        '    - rules_compendium_access'
      ]
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /Duplicate capability family id: rules_compendium_access/
    );
  });

  it('rejects malformed character schema documents', () => {
    const moduleRoot = createModuleRoot({
      characterSchemaLines: ['type: prompt_assisted']
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /Invalid schema\.character JSON Schema/i
    );
  });

  it('rejects malformed character creation documents', () => {
    const moduleRoot = createModuleRoot({
      characterCreationLines: [
        'type: prompt_assisted',
        'steps:',
        '  not-an-array: true'
      ]
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /Invalid character\.creation document/i
    );
  });

  it('rejects invalid character mapping resource path pointers before runtime use', () => {
    const moduleRoot = createModuleRoot({
      extraCharacterLines: [
        '    resourcePaths:',
        '      stamina: not-a-pointer'
      ]
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /invalid json pointer/i
    );
  });

  it('rejects invalid creation target pointers before drafting starts', () => {
    const moduleRoot = createModuleRoot({
      characterCreationLines: [
        'type: prompt_assisted',
        'steps:',
        '  - id: archetype',
        '    prompt: Ask what kind of hero they want to be.',
        '    target: not-a-pointer'
      ]
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /invalid json pointer/i
    );
  });

  it('rejects prompt-assisted creation steps without targets', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      characterCreationLines: [
        'type: prompt_assisted',
        'steps:',
        '  - id: archetype',
        '    prompt: Ask what kind of hero they want to be.'
      ]
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /target/i
    );
  });

  it('rejects empty authoring pointers before runtime use', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraCharacterLines: [
        '    resourcePaths:',
        '      stamina: ""'
      ]
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /expected string to have >=1 characters/i
    );
  });

  it('rejects a profile-linked initiative when the resolution profile is missing', () => {
    const moduleRoot = createModuleRoot({
      extraTopLevelLines: [
        'resolution:',
        '  profiles: resolution/profiles.yaml',
        'cadence:',
        '  definitions: cadence/definitions.yaml'
      ]
    });

    writeResolutionProfiles(moduleRoot, [
      'profiles:',
      '  - id: stealth',
      '    kind: check',
      '    modifier:',
      '      terms:',
      '        - label: Stealth total',
      '          source: derived_cache',
      '          scope: actor',
      '          path: /checks/stealth/total'
    ]);
    writeCadenceDefinitions(moduleRoot, [
      'initiative:',
      '  mode: profile',
      '  profileId: missing_profile',
      'counters:',
      '  - id: round',
      'actionSlots: []',
      'travelPaces: []',
      'restKinds: []'
    ]);

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /resolution profile/i
    );
  });

  it('rejects unknown completion recoveries in cadence rest kinds', () => {
    const moduleRoot = createModuleRoot({
      extraTopLevelLines: ['cadence:', '  definitions: cadence/definitions.yaml']
    });

    writeCadenceDefinitions(moduleRoot, [
      'counters:',
      '  - id: round',
      'actionSlots: []',
      'travelPaces: []',
      'restKinds:',
      '  - id: camp',
      '    completionRecoveries:',
      '      - missing_recovery'
    ]);

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /completion recovery/i
    );
  });

  it('rejects missing step_count cadence counters', () => {
    const moduleRoot = createModuleRoot({
      extraTopLevelLines: ['cadence:', '  definitions: cadence/definitions.yaml']
    });

    writeCadenceDefinitions(moduleRoot, [
      'counters: []',
      'actionSlots: []',
      'travelPaces: []',
      'restKinds: []'
    ]);

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /step_count/i
    );
  });

  it('rejects duplicate rule ids across the loaded module rule collection', () => {
    const moduleRoot = createModuleRoot({
      rulesPaths: ['rules/ability_checks.yaml', 'rules/initiative.yaml']
    });

    writeFileSync(
      path.join(moduleRoot, 'rules', 'initiative.yaml'),
      [
        'id: ability_checks',
        'title: Duplicate Ability Checks',
        'text: Duplicate rule content.'
      ].join('\n')
    );

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /duplicate rule id/i
    );
  });

  it('rejects modules without character metadata', () => {
    const moduleRoot = createModuleRoot({
      omitCharacterMetadata: true
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /character/i
    );
  });

  it('rejects unsupported extension modes', () => {
    const moduleRoot = createModuleRoot({
      extensionsMode: 'plugin'
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      'Unsupported module extension mode: plugin'
    );
  });

  it('rejects rules paths that escape the module root', () => {
    const moduleRoot = createModuleRoot({
      rulesPaths: ['../outside.yaml']
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      'Resolved module path "../outside.yaml" escapes module root'
    );
  });

  it('rejects prompts roots that escape the module root', () => {
    const moduleRoot = createModuleRoot({
      promptsRoot: '../outside-prompts'
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      'Resolved module path "../outside-prompts" escapes module root'
    );
  });

  it('rejects prompts roots that escape through a symlink', () => {
    const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-loader-'));
    const moduleRoot = path.join(rootDir, 'system');
    const escapedPromptsRoot = path.join(rootDir, 'outside-prompts');
    const schemaDir = path.join(moduleRoot, 'schema');
    const creationDir = path.join(moduleRoot, 'creation');

    mkdirSync(moduleRoot, { recursive: true });
    mkdirSync(schemaDir, { recursive: true });
    mkdirSync(creationDir, { recursive: true });
    mkdirSync(escapedPromptsRoot, { recursive: true });
    writeFileSync(path.join(schemaDir, 'character.yaml'), 'type: object');
    writeFileSync(
      path.join(schemaDir, 'resources.yaml'),
      [
        'resources:',
        '  - id: stamina',
        '    visibility: public',
        '    initialValue:',
        '      kind: fixed',
        '      value: 6',
        '    maxValue:',
        '      kind: fixed',
        '      value: 6',
        'recoveries: []'
      ].join('\n')
    );
    writeFileSync(
      path.join(schemaDir, 'effects.yaml'),
      [
        'effects:',
        '  - id: watchful_focus',
        '    visibility: public',
        '    exclusiveSlotKey: focus',
        '    exclusiveBehavior: supersede',
        '    duration:',
        '      kind: step_count',
        '      counter: round',
        '      amount: 10'
      ].join('\n')
    );
    writeFileSync(
      path.join(creationDir, 'character.yaml'),
      [
        'type: prompt_assisted',
        'steps: []'
      ].join('\n')
    );
    writeFileSync(
      path.join(moduleRoot, 'module.yaml'),
      [
        'id: symlink-escape',
        'version: 0.1.0',
        'displayName: Symlink Escape',
        'engineVersion: 1',
        'defaultLocale: en',
        'supportedLocales:',
        '  - en',
        'schema:',
        '  character: schema/character.yaml',
        '  resources: schema/resources.yaml',
        '  effects: schema/effects.yaml',
        'character:',
        '  creation: creation/character.yaml',
        '  mappings:',
        '    displayName: /identity/name',
        '    summary:',
        '      - /identity/archetype',
        '      - /narrative/origin',
        '    primaryTraits:',
        '      - /mechanics/core',
        '    resourcePaths:',
        '      stamina: /resources/stamina',
        'rules: []',
        'prompts:',
        '  root: prompts',
        'extensions:',
        '  mode: declarative'
      ].join('\n')
    );
    symlinkSync(escapedPromptsRoot, path.join(moduleRoot, 'prompts'));

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep))
    ).toThrowError(/Resolved module path "prompts" escapes module root/);
  });

  it('rejects unknown top-level manifest keys', () => {
    const moduleRoot = createModuleRoot({
      extraTopLevelLines: ['experimental: true']
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /Unrecognized key/i
    );
  });

  it.each([
    ['schema', ['  experimental: true']],
    ['prompts', ['  experimental: true']],
    ['extensions', ['  experimental: true']]
  ])('rejects unexpected keys in %s manifest objects', (section, lines) => {
    const moduleRoot = createModuleRoot({
      extraSchemaLines: section === 'schema' ? lines : undefined,
      extraPromptsLines: section === 'prompts' ? lines : undefined,
      extraExtensionsLines: section === 'extensions' ? lines : undefined
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /Unrecognized key/i
    );
  });

  it('rejects unexpected keys in rule YAML', () => {
    const moduleRoot = createModuleRoot({
      ruleFileLines: [
        'id: ability_checks',
        'title: Ability Checks',
        'text: Roll when the outcome is uncertain.',
        'experimental: true'
      ]
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /Unrecognized key/i
    );
  });

  it('rejects a defaultLocale that is not listed in supportedLocales', () => {
    const moduleRoot = createModuleRoot({
      defaultLocale: 'fr',
      supportedLocales: ['en']
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /defaultLocale.*supportedLocales/i
    );
  });

  it('rejects missing schema files before loading rules or prompts', () => {
    const moduleRoot = createModuleRoot({
      omitCharacterMetadata: false,
      omitSchemaFiles: ['effects.yaml']
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /schema\.effects|effects\.yaml/i
    );
  });

  it('rejects a missing prompts root before returning the module', () => {
    const moduleRoot = createModuleRoot({
      omitCharacterMetadata: false,
      omitPromptsRoot: true
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /prompts\.root|prompts/i
    );
  });
});
