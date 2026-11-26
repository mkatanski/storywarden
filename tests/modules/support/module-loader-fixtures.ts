import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function writeModuleFile(rootDir: string, lines: string[]) {
  writeFileSync(path.join(rootDir, 'module.yaml'), lines.join('\n'));
}

export function createRuleFileLines(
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

export function writeCompendiumBundle(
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

export function createModuleRoot(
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

export function writeResolutionProfiles(rootDir: string, lines: string[]) {
  const resolutionDir = path.join(rootDir, 'resolution');

  mkdirSync(resolutionDir, { recursive: true });
  writeFileSync(path.join(resolutionDir, 'profiles.yaml'), lines.join('\n'));
}

export function writeCadenceDefinitions(rootDir: string, lines: string[]) {
  const cadenceDir = path.join(rootDir, 'cadence');

  mkdirSync(cadenceDir, { recursive: true });
  writeFileSync(path.join(cadenceDir, 'definitions.yaml'), lines.join('\n'));
}
