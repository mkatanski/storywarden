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
import { describe, it } from 'vitest';
import { defined } from '../support/defined.js';
import { expect } from '../support/expect.js';
import { loadPinnedSystemModule, loadSystemModule } from '../../src/modules/module-loader.js';
import { assertContainedSegments, DEFAULT_SYSTEMS_ROOT } from '../../src/modules/module-root.js';

function writeModuleFile(rootDir: string, lines: string[]) {
  writeFileSync(path.join(rootDir, 'module.yaml'), lines.join('\n'));
}

function createRuleFileLines(
  options: {
    id?: string;
    title?: string;
    summary?: string;
    text?: string;
    sectionType?: string;
    tags?: string[];
    linkedRules?: string[];
    relationships?: Array<{
      kind: string;
      targetKind: string;
      targetId: string;
    }>;
    sourceId?: string;
    citation?: string;
    locator?: string;
    extraLines?: string[];
  } = {}
) {
  const lines = [
    `id: ${options.id ?? 'ability_checks'}`,
    `title: ${options.title ?? 'Ability Checks'}`,
    `summary: ${options.summary ?? 'Core guidance for uncertain actions.'}`,
    `text: ${options.text ?? 'Roll when the outcome is uncertain.'}`,
    `sectionType: ${options.sectionType ?? 'procedure'}`,
    'tags:',
    ...(options.tags ?? ['core', 'resolution']).map((tag) => `  - ${tag}`)
  ];

  if ((options.linkedRules ?? []).length > 0) {
    lines.push('linkedRules:');
    lines.push(
      ...(options.linkedRules ?? []).flatMap((linkedRuleId) => [
        '  - kind: rules_section',
        `    id: ${linkedRuleId}`
      ])
    );
  } else {
    lines.push('linkedRules: []');
  }

  if ((options.relationships ?? []).length > 0) {
    lines.push('relationships:');
    lines.push(
      ...(options.relationships ?? []).flatMap((relationship) => [
        `  - kind: ${relationship.kind}`,
        '    target:',
        `      kind: ${relationship.targetKind}`,
        `      id: ${relationship.targetId}`,
        '    qualifiers: []'
      ])
    );
  } else {
    lines.push('relationships: []');
  }

  lines.push(
    'source:',
    `  - sourceId: ${options.sourceId ?? 'core_rules'}`,
    `    citation: ${options.citation ?? 'Core Rules'}`,
    `    locator: ${options.locator ?? 'Rules Reference'}`
  );

  if (options.extraLines) {
    lines.push(...options.extraLines);
  }

  return lines;
}

function writeCompendiumBundle(
  rootDir: string,
  input: {
    definitionsLines: string[];
    sourcesLines: string[];
    recordsLines: string[];
    recipesLines: string[];
    schemaFiles: Record<string, string[]>;
  }
) {
  const compendiumDir = path.join(rootDir, 'compendium');
  const schemaDir = path.join(compendiumDir, 'schema');

  mkdirSync(schemaDir, { recursive: true });
  writeFileSync(path.join(compendiumDir, 'definitions.yaml'), input.definitionsLines.join('\n'));
  writeFileSync(path.join(compendiumDir, 'sources.yaml'), input.sourcesLines.join('\n'));
  writeFileSync(path.join(compendiumDir, 'records.yaml'), input.recordsLines.join('\n'));
  writeFileSync(path.join(compendiumDir, 'recipes.yaml'), input.recipesLines.join('\n'));

  for (const [fileName, lines] of Object.entries(input.schemaFiles)) {
    writeFileSync(path.join(schemaDir, fileName), lines.join('\n'));
  }
}

function createModuleRoot(
  options: {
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
  } = {}
) {
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-loader-'));
  const schemaDir = path.join(rootDir, 'schema');
  const creationDir = path.join(rootDir, 'creation');
  const rulesDir = path.join(rootDir, 'rules');
  const promptsDir = path.join(rootDir, 'prompts');
  const narrativeDir = path.join(rootDir, 'narrative');
  const templatesCharactersDir = path.join(rootDir, 'templates', 'characters');
  const schemaFiles = ['character.yaml', 'resources.yaml', 'effects.yaml'];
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

  writeFileSync(ruleFile, (options.ruleFileLines ?? createRuleFileLines()).join('\n'));

  writeModuleFile(rootDir, [
    'id: example-fantasy',
    'version: 0.2.0',
    'displayName: Example Fantasy',
    'engineVersion: 1',
    `defaultLocale: ${options.defaultLocale ?? 'en'}`,
    'supportedLocales:',
    ...(options.supportedLocales ?? ['en']).map((locale) => `  - ${locale}`),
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
      ? ['narrative:', '  definitions: narrative/definitions.yaml']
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

  it('loads a module with enriched rules metadata, compendium records, and bundle recipes', () => {
    const moduleRoot = createModuleRoot({
      rulesPaths: ['rules/ability_checks.yaml', 'rules/initiative.yaml'],
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - rules_compendium_access',
        'compendium:',
        '  definitions: compendium/definitions.yaml',
        '  sources: compendium/sources.yaml',
        '  records:',
        '    - compendium/records.yaml',
        '  recipes: compendium/recipes.yaml'
      ],
      ruleFileLines: createRuleFileLines({
        linkedRules: ['initiative'],
        relationships: [
          {
            kind: 'cross_reference',
            targetKind: 'rules_section',
            targetId: 'initiative'
          }
        ]
      })
    });

    writeFileSync(
      path.join(moduleRoot, 'rules', 'initiative.yaml'),
      createRuleFileLines({
        id: 'initiative',
        title: 'Initiative',
        summary: 'Combat turn order for the module.',
        text: 'Roll initiative at the start of combat and act in descending order.',
        sectionType: 'combat_procedure',
        tags: ['combat', 'order'],
        linkedRules: ['ability_checks'],
        relationships: [
          {
            kind: 'cross_reference',
            targetKind: 'rules_section',
            targetId: 'ability_checks'
          }
        ],
        locator: 'Initiative'
      }).join('\n')
    );

    writeCompendiumBundle(moduleRoot, {
      definitionsLines: [
        'kinds:',
        '  - id: class',
        '    dataSchema: schema/class.schema.yaml',
        '    filterableFacetKeys:',
        '      - role',
        '    relationshipKinds:',
        '      - grants_feature',
        '  - id: feature',
        '    dataSchema: schema/feature.schema.yaml',
        '    filterableFacetKeys:',
        '      - tier',
        'relationshipKinds:',
        '  - id: grants_feature',
        '    sourceKinds:',
        '      - class',
        '    targetKinds:',
        '      - feature',
        '  - id: cross_reference',
        '    sourceKinds:',
        '      - rules_section',
        '    targetKinds:',
        '      - rules_section'
      ],
      sourcesLines: [
        'sources:',
        '  - id: core_rules',
        '    title: Core Rules',
        '    locator: Chapter 1'
      ],
      recordsLines: [
        'records:',
        '  - kind: class',
        '    id: fighter',
        '    name: Fighter',
        '    aliases: []',
        '    summary: Martial expert who thrives in direct combat.',
        '    text: Fighters master arms, armor, and battlefield control.',
        '    tags:',
        '      - martial',
        '    facets:',
        '      - key: role',
        '        type: string',
        '        value: defender',
        '    linkedRules:',
        '      - kind: rules_section',
        '        id: ability_checks',
        '    relationships:',
        '      - kind: grants_feature',
        '        target:',
        '          kind: feature',
        '          id: second_wind',
        '        qualifiers: []',
        '    source:',
        '      - sourceId: core_rules',
        '        citation: Core Rules',
        '        locator: Class Chapter',
        '    data:',
        '      hitDie: d10',
        '  - kind: feature',
        '    id: second_wind',
        '    name: Second Wind',
        '    aliases: []',
        '    summary: Recover resolve in the middle of a fight.',
        '    tags:',
        '      - recovery',
        '    facets:',
        '      - key: tier',
        '        type: number',
        '        value: 1',
        '    linkedRules:',
        '      - kind: rules_section',
        '        id: initiative',
        '    relationships: []',
        '    source:',
        '      - sourceId: core_rules',
        '        citation: Core Rules',
        '        locator: Feature Chapter',
        '    data:',
        '      level: 1'
      ],
      recipesLines: [
        'recipes:',
        '  - id: starter_class_package',
        '    seedKinds:',
        '      - class',
        '    includeDirectLinkedRules: true',
        '    relationshipKinds:',
        '      - grants_feature',
        '    allowFollowupHop: true',
        '    maxRecords: 6',
        '    maxRulesSections: 6',
        '    maxRelationships: 6'
      ],
      schemaFiles: {
        'class.schema.yaml': [
          'type: object',
          'required:',
          '  - hitDie',
          'properties:',
          '  hitDie:',
          '    type: string',
          '    minLength: 2',
          'additionalProperties: false'
        ],
        'feature.schema.yaml': [
          'type: object',
          'required:',
          '  - level',
          'properties:',
          '  level:',
          '    type: integer',
          '    minimum: 1',
          'additionalProperties: false'
        ]
      }
    });

    const system = loadSystemModule(pathToFileURL(moduleRoot + path.sep));

    expect(system.rules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'ability_checks',
          summary: 'Core guidance for uncertain actions.',
          sectionType: 'procedure',
          tags: ['core', 'resolution'],
          linkedRules: [{ kind: 'rules_section', id: 'initiative' }],
          relationships: [
            expect.objectContaining({
              kind: 'cross_reference',
              target: { kind: 'rules_section', id: 'initiative' }
            })
          ],
          source: [
            expect.objectContaining({
              sourceId: 'core_rules'
            })
          ]
        })
      ])
    );
    expect(system.compendium).toEqual(
      expect.objectContaining({
        definitions: expect.objectContaining({
          kinds: expect.arrayContaining([
            expect.objectContaining({ id: 'class' }),
            expect.objectContaining({ id: 'feature' })
          ])
        }),
        records: expect.arrayContaining([
          expect.objectContaining({
            kind: 'class',
            id: 'fighter',
            linkedRules: [{ kind: 'rules_section', id: 'ability_checks' }]
          }),
          expect.objectContaining({
            kind: 'feature',
            id: 'second_wind'
          })
        ]),
        recipes: [
          expect.objectContaining({
            id: 'starter_class_package',
            relationshipKinds: ['grants_feature']
          })
        ]
      })
    );
  });

  it('rejects undeclared kinds, bad linked rules, and unknown relationship targets', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - rules_compendium_access',
        'compendium:',
        '  definitions: compendium/definitions.yaml',
        '  sources: compendium/sources.yaml',
        '  records:',
        '    - compendium/records.yaml',
        '  recipes: compendium/recipes.yaml'
      ],
      ruleFileLines: createRuleFileLines()
    });

    writeCompendiumBundle(moduleRoot, {
      definitionsLines: [
        'kinds:',
        '  - id: class',
        '    dataSchema: schema/class.schema.yaml',
        '    relationshipKinds:',
        '      - grants_feature',
        '  - id: feature',
        '    dataSchema: schema/feature.schema.yaml',
        'relationshipKinds:',
        '  - id: grants_feature',
        '    sourceKinds:',
        '      - class',
        '      - spell',
        '    targetKinds:',
        '      - feature'
      ],
      sourcesLines: ['sources:', '  - id: core_rules', '    title: Core Rules'],
      recordsLines: [
        'records:',
        '  - kind: spell',
        '    id: ember_dart',
        '    name: Ember Dart',
        '    aliases: []',
        '    summary: A quick burst of fire.',
        '    tags: []',
        '    facets: []',
        '    linkedRules:',
        '      - kind: rules_section',
        '        id: missing_rule',
        '    relationships:',
        '      - kind: grants_feature',
        '        target:',
        '          kind: feature',
        '          id: missing',
        '        qualifiers: []',
        '    source:',
        '      - sourceId: core_rules',
        '        citation: Core Rules',
        '    data:',
        '      level: 1'
      ],
      recipesLines: ['recipes: []'],
      schemaFiles: {
        'class.schema.yaml': ['type: object', 'properties: {}', 'additionalProperties: true'],
        'feature.schema.yaml': ['type: object', 'properties: {}', 'additionalProperties: true']
      }
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /spell[\s\S]*missing_rule[\s\S]*missing/i
    );
  });

  it('rejects duplicate compendium record ids across record files', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - rules_compendium_access',
        'compendium:',
        '  definitions: compendium/definitions.yaml',
        '  sources: compendium/sources.yaml',
        '  records:',
        '    - compendium/records.yaml',
        '    - compendium/records-extra.yaml',
        '  recipes: compendium/recipes.yaml'
      ]
    });

    writeCompendiumBundle(moduleRoot, {
      definitionsLines: [
        'kinds:',
        '  - id: class',
        '    dataSchema: schema/class.schema.yaml',
        '    filterableFacetKeys:',
        '      - role',
        'relationshipKinds: []'
      ],
      sourcesLines: ['sources:', '  - id: core_rules', '    title: Core Rules'],
      recordsLines: [
        'records:',
        '  - kind: class',
        '    id: fighter',
        '    name: Fighter',
        '    aliases: []',
        '    summary: First fighter declaration.',
        '    tags: []',
        '    facets:',
        '      - key: role',
        '        type: string',
        '        value: defender',
        '    linkedRules: []',
        '    relationships: []',
        '    source:',
        '      - sourceId: core_rules',
        '        citation: Core Rules',
        '    data:',
        '      hitDie: d10'
      ],
      recipesLines: ['recipes: []'],
      schemaFiles: {
        'class.schema.yaml': [
          'type: object',
          'required:',
          '  - hitDie',
          'properties:',
          '  hitDie:',
          '    type: string',
          'additionalProperties: false'
        ]
      }
    });
    writeFileSync(
      path.join(moduleRoot, 'compendium', 'records-extra.yaml'),
      [
        'records:',
        '  - kind: class',
        '    id: fighter',
        '    name: Fighter Duplicate',
        '    aliases: []',
        '    summary: Second fighter declaration.',
        '    tags: []',
        '    facets:',
        '      - key: role',
        '        type: string',
        '        value: striker',
        '    linkedRules: []',
        '    relationships: []',
        '    source:',
        '      - sourceId: core_rules',
        '        citation: Core Rules',
        '    data:',
        '      hitDie: d10'
      ].join('\n')
    );

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /Duplicate compendium record id "class:fighter"/
    );
  });

  it('requires rules_compendium_access when compendium is declared', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: [
        'compendium:',
        '  definitions: compendium/definitions.yaml',
        '  sources: compendium/sources.yaml',
        '  records:',
        '    - compendium/records.yaml',
        '  recipes: compendium/recipes.yaml'
      ]
    });

    writeCompendiumBundle(moduleRoot, {
      definitionsLines: [
        'kinds:',
        '  - id: class',
        '    dataSchema: schema/class.schema.yaml',
        'relationshipKinds: []'
      ],
      sourcesLines: ['sources:', '  - id: core_rules', '    title: Core Rules'],
      recordsLines: [
        'records:',
        '  - kind: class',
        '    id: fighter',
        '    name: Fighter',
        '    aliases: []',
        '    summary: Martial expert.',
        '    tags: []',
        '    facets: []',
        '    linkedRules: []',
        '    relationships: []',
        '    source:',
        '      - sourceId: core_rules',
        '        citation: Core Rules',
        '    data:',
        '      hitDie: d10'
      ],
      recipesLines: ['recipes: []'],
      schemaFiles: {
        'class.schema.yaml': [
          'type: object',
          'required:',
          '  - hitDie',
          'properties:',
          '  hitDie:',
          '    type: string',
          'additionalProperties: false'
        ]
      }
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /compendium requires capabilities\.families to include "rules_compendium_access"/
    );
  });

  it('rejects rules_compendium_access without a compendium block', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: ['capabilities:', '  families:', '    - rules_compendium_access']
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /rules_compendium_access requires a compendium block/
    );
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
      resourcesDocumentLines: ['resources: []', 'recoveries: []'],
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
        '    - entity_instantiation',
        '  advancementDerivedActorState:',
        '    provider: dnd5e_srd_v1',
        '    config: capabilities/advancement-derived-state.yaml',
        'compendium:',
        '  definitions: compendium/definitions.yaml',
        '  sources: compendium/sources.yaml',
        '  records:',
        '    - compendium/records.yaml',
        '  recipes: compendium/recipes.yaml'
      ]
    });

    writeCompendiumBundle(moduleRoot, {
      definitionsLines: [
        'kinds:',
        '  - id: class',
        '    dataSchema: schema/class.schema.yaml',
        'relationshipKinds: []'
      ],
      sourcesLines: ['sources:', '  - id: core_rules', '    title: Core Rules'],
      recordsLines: [
        'records:',
        '  - kind: class',
        '    id: fighter',
        '    name: Fighter',
        '    aliases: []',
        '    summary: Martial expert.',
        '    tags: []',
        '    facets: []',
        '    linkedRules: []',
        '    relationships: []',
        '    source:',
        '      - sourceId: core_rules',
        '        citation: Core Rules',
        '    data:',
        '      hitDie: d10'
      ],
      recipesLines: ['recipes: []'],
      schemaFiles: {
        'class.schema.yaml': [
          'type: object',
          'required:',
          '  - hitDie',
          'properties:',
          '  hitDie:',
          '    type: string',
          'additionalProperties: false'
        ]
      }
    });
    const capabilitiesRoot = path.join(moduleRoot, 'capabilities');
    mkdirSync(capabilitiesRoot, { recursive: true });
    writeFileSync(
      path.join(capabilitiesRoot, 'advancement-derived-state.yaml'),
      [
        'canonicalAdvancementPath: /mechanics/advancement',
        'lookupRoles:',
        '  classTrackSource: required',
        '  breakpointResolution: required',
        '  progressionScaling: required',
        '  grantedFeatureResolution: required',
        'compatibility:',
        '  derivedCacheLayout: dnd5e_srd_v1'
      ].join('\n'),
      'utf8'
    );

    const system = loadSystemModule(pathToFileURL(moduleRoot + path.sep));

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
  });

  it('loads advancement-derived-state provider config without hardcoding authored kind ids', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - advancement_derived_actor_state',
        '  advancementDerivedActorState:',
        '    provider: dnd5e_srd_v1',
        '    config: capabilities/advancement-derived-state.yaml'
      ]
    });

    const capabilitiesRoot = path.join(moduleRoot, 'capabilities');
    mkdirSync(capabilitiesRoot, { recursive: true });
    writeFileSync(
      path.join(capabilitiesRoot, 'advancement-derived-state.yaml'),
      [
        'canonicalAdvancementPath: /mechanics/advancement',
        'lookupRoles:',
        '  classTrackSource: required',
        '  breakpointResolution: required',
        '  progressionScaling: required',
        '  grantedFeatureResolution: required',
        'compatibility:',
        '  derivedCacheLayout: dnd5e_srd_v1'
      ].join('\n'),
      'utf8'
    );

    const system = loadSystemModule(pathToFileURL(moduleRoot + path.sep));

    expect(system.advancementDerivedActorState).toEqual({
      provider: 'dnd5e_srd_v1',
      configPath: expect.stringContaining('capabilities/advancement-derived-state.yaml'),
      config: {
        canonicalAdvancementPath: '/mechanics/advancement',
        lookupRoles: {
          classTrackSource: 'required',
          breakpointResolution: 'required',
          progressionScaling: 'required',
          grantedFeatureResolution: 'required'
        },
        compatibility: {
          derivedCacheLayout: 'dnd5e_srd_v1'
        }
      }
    });
  });

  it('rejects unknown advancement-derived-state providers during module load', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - advancement_derived_actor_state',
        '  advancementDerivedActorState:',
        '    provider: unknown_provider',
        '    config: capabilities/advancement-derived-state.yaml'
      ]
    });

    const capabilitiesRoot = path.join(moduleRoot, 'capabilities');
    mkdirSync(capabilitiesRoot, { recursive: true });
    writeFileSync(
      path.join(capabilitiesRoot, 'advancement-derived-state.yaml'),
      [
        'canonicalAdvancementPath: /mechanics/advancement',
        'lookupRoles: {}',
        'compatibility:',
        '  derivedCacheLayout: dnd5e_srd_v1'
      ].join('\n'),
      'utf8'
    );

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /Unknown advancement-derived-state provider: unknown_provider/
    );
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
      characterCreationLines: ['type: prompt_assisted', 'steps:', '  not-an-array: true']
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /Invalid character\.creation document/i
    );
  });

  it('rejects invalid character mapping resource path pointers before runtime use', () => {
    const moduleRoot = createModuleRoot({
      extraCharacterLines: ['    resourcePaths:', '      stamina: not-a-pointer']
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

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(/target/i);
  });

  it('rejects empty authoring pointers before runtime use', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraCharacterLines: ['    resourcePaths:', '      stamina: ""']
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
      createRuleFileLines({
        id: 'ability_checks',
        title: 'Duplicate Ability Checks',
        summary: 'Duplicate rule entry for integrity testing.',
        text: 'Duplicate rule content.',
        locator: 'Duplicate Ability Checks'
      }).join('\n')
    );

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /duplicate rule id/i
    );
  });

  it('rejects modules without character metadata', () => {
    const moduleRoot = createModuleRoot({
      omitCharacterMetadata: true
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(/character/i);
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
      ['type: prompt_assisted', 'steps: []'].join('\n')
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

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /Resolved module path "prompts" escapes module root/
    );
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
      ruleFileLines: createRuleFileLines({
        extraLines: ['experimental: true']
      })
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

describe('pinned system module helpers', () => {
  it('rejects escaping segments lexically without resolving the target', () => {
    expect(() => {
      assertContainedSegments(DEFAULT_SYSTEMS_ROOT, '..', 'x');
    }).toThrowError(/escapes systems root/);
    expect(() => {
      assertContainedSegments(DEFAULT_SYSTEMS_ROOT, 'missing-system', '1.0.0');
    }).not.toThrow();
  });

  it('loads a pinned module by id and version', () => {
    const system = loadPinnedSystemModule(DEFAULT_SYSTEMS_ROOT, 'example-fantasy', '0.2.0');

    expect(system.id).toBe('example-fantasy');
    expect(system.version).toBe('0.2.0');
  });

  it('refuses a pinned module outside the systems root', () => {
    expect(() => loadPinnedSystemModule(DEFAULT_SYSTEMS_ROOT, '..', 'src')).toThrowError(
      /escapes systems root/
    );
  });
});
