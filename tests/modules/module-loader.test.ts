import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadSystemModule } from '../../src/modules/module-loader.js';

function writeModuleFile(rootDir: string, lines: string[]) {
  writeFileSync(path.join(rootDir, 'module.yaml'), lines.join('\n'));
}

function createModuleRoot(options: {
  defaultLocale?: string;
  supportedLocales?: string[];
  extraTopLevelLines?: string[];
  extraSchemaLines?: string[];
  extraPromptsLines?: string[];
  extraExtensionsLines?: string[];
  ruleFileLines?: string[];
  omitSchemaFiles?: string[];
  omitPromptsRoot?: boolean;
} = {}) {
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-loader-'));
  const schemaDir = path.join(rootDir, 'schema');
  const rulesDir = path.join(rootDir, 'rules');
  const promptsDir = path.join(rootDir, 'prompts');
  const schemaFiles = [
    'character.yaml',
    'resources.yaml',
    'effects.yaml'
  ];
  const ruleFile = path.join(rulesDir, 'ability_checks.yaml');

  mkdirSync(schemaDir, { recursive: true });
  mkdirSync(rulesDir, { recursive: true });

  if (!options.omitPromptsRoot) {
    mkdirSync(promptsDir, { recursive: true });
  }

  for (const fileName of schemaFiles) {
    if (!options.omitSchemaFiles?.includes(fileName)) {
      writeFileSync(path.join(schemaDir, fileName), 'kind: schema');
    }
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
    ...(options.extraSchemaLines ?? []),
    'rules:',
    '  - rules/ability_checks.yaml',
    'prompts:',
    '  root: prompts',
    ...(options.extraPromptsLines ?? []),
    'extensions:',
    '  mode: declarative',
    ...(options.extraExtensionsLines ?? []),
    ...(options.extraTopLevelLines ?? [])
  ]);

  return rootDir;
}

describe('loadSystemModule', () => {
  it('loads a declarative module with prompt roots and rules text', () => {
    const moduleRoot = fileURLToPath(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );

    expect(system.id).toBe('example-fantasy');
    expect(system.version).toBe('0.2.0');
    expect(system.defaultLocale).toBe('en');
    expect(system.promptsRoot).toBe(path.join(moduleRoot, 'prompts'));
    expect(system.rules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'ability_checks',
          title: 'Ability Checks'
        })
      ])
    );
  });

  it('rejects unsupported extension modes', () => {
    expect(() =>
      loadSystemModule(
        new URL('../fixtures/invalid-plugin-system/', import.meta.url)
      )
    ).toThrowError('Unsupported module extension mode: plugin');
  });

  it('rejects rules paths that escape the module root', () => {
    expect(() =>
      loadSystemModule(
        new URL('../fixtures/escaped-rules-system/', import.meta.url)
      )
    ).toThrowError(
      'Resolved module path "../outside.yaml" escapes module root'
    );
  });

  it('rejects prompts roots that escape the module root', () => {
    expect(() =>
      loadSystemModule(
        new URL('../fixtures/escaped-prompts-system/', import.meta.url)
      )
    ).toThrowError(
      'Resolved module path "../outside-prompts" escapes module root'
    );
  });

  it('rejects prompts roots that escape through a symlink', () => {
    const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-loader-'));
    const moduleRoot = path.join(rootDir, 'system');
    const escapedPromptsRoot = path.join(rootDir, 'outside-prompts');
    const schemaDir = path.join(moduleRoot, 'schema');

    mkdirSync(moduleRoot, { recursive: true });
    mkdirSync(schemaDir, { recursive: true });
    mkdirSync(escapedPromptsRoot, { recursive: true });
    writeFileSync(path.join(schemaDir, 'character.yaml'), 'kind: schema');
    writeFileSync(path.join(schemaDir, 'resources.yaml'), 'kind: schema');
    writeFileSync(path.join(schemaDir, 'effects.yaml'), 'kind: schema');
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
      omitSchemaFiles: ['effects.yaml']
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /schema\.effects|effects\.yaml/i
    );
  });

  it('rejects a missing prompts root before returning the module', () => {
    const moduleRoot = createModuleRoot({
      omitPromptsRoot: true
    });

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /prompts\.root|prompts/i
    );
  });
});
