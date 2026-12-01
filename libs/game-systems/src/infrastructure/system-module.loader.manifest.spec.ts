import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { loadSystemModule } from './system-module.loader';
import { inspectSystemModule } from './system-module-inspection';
import { createModuleRoot, createRuleFileLines } from '../testing/module-loader-fixtures';
import { builtInAdvancementProviders } from '../testing/providers';

describe('loadSystemModule', () => {
  it('rejects modules without character metadata', () => {
    const moduleRoot = createModuleRoot({
      omitCharacterMetadata: true
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/character/i);
  });

  it('rejects unsupported extension modes', () => {
    const moduleRoot = createModuleRoot({
      extensionsMode: 'plugin'
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow('Unsupported module extension mode: plugin');
  });

  it('reports an unsupported extension mode and a bad defaultLocale and keeps checking', () => {
    const moduleRoot = createModuleRoot({
      extensionsMode: 'plugin',
      defaultLocale: 'fr',
      supportedLocales: ['en'],
      omitPromptsRoot: true
    });

    const inspection = inspectSystemModule(
      pathToFileURL(moduleRoot + path.sep),
      builtInAdvancementProviders
    );

    expect(inspection.module).toBeUndefined();
    expect(inspection.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(
      expect.arrayContaining([
        'module_extension_mode_unsupported',
        'module_default_locale_invalid',
        'module_directory_invalid'
      ])
    );
  });

  it('rejects rules paths that escape the module root', () => {
    const moduleRoot = createModuleRoot({
      rulesPaths: ['../outside.yaml']
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow('Resolved module path "../outside.yaml" escapes module root');
  });

  it('rejects prompts roots that escape the module root', () => {
    const moduleRoot = createModuleRoot({
      promptsRoot: '../outside-prompts'
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow('Resolved module path "../outside-prompts" escapes module root');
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

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/Resolved module path "prompts" escapes module root/);
  });

  it('rejects unknown top-level manifest keys', () => {
    const moduleRoot = createModuleRoot({
      extraTopLevelLines: ['experimental: true']
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/Unrecognized key/i);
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

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/Unrecognized key/i);
  });

  it('rejects unexpected keys in rule YAML', () => {
    const moduleRoot = createModuleRoot({
      ruleFileLines: createRuleFileLines({
        extraLines: ['experimental: true']
      })
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/Unrecognized key/i);
  });

  it('rejects a defaultLocale that is not listed in supportedLocales', () => {
    const moduleRoot = createModuleRoot({
      defaultLocale: 'fr',
      supportedLocales: ['en']
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/defaultLocale.*supportedLocales/i);
  });

  it.each([
    [
      'defaultLocale',
      '../outside',
      { defaultLocale: '../outside', supportedLocales: ['en', '../outside'] },
      'defaultLocale'
    ],
    [
      'supportedLocales',
      'pl/x',
      { defaultLocale: 'en', supportedLocales: ['en', 'pl/x'] },
      'supportedLocales.1'
    ],
    [
      'supportedLocales',
      'e',
      { defaultLocale: 'en', supportedLocales: ['en', 'e'] },
      'supportedLocales.1'
    ]
  ])(
    'rejects %s %j, which is no single safe path segment, naming the field and the rule',
    (_field, _locale, locales, fieldPath) => {
      const moduleRoot = createModuleRoot(locales);

      expect(() =>
        loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
      ).toThrow(
        `${fieldPath}: must be a locale such as en or pt-BR, of at least 2 letters, digits, ` +
          'dots, underscores and hyphens, starting with a letter or a digit'
      );
    }
  );

  it('rejects missing schema files before loading rules or prompts', () => {
    const moduleRoot = createModuleRoot({
      omitCharacterMetadata: false,
      omitSchemaFiles: ['effects.yaml']
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/schema\.effects|effects\.yaml/i);
  });

  it('rejects a missing prompts root before returning the module', () => {
    const moduleRoot = createModuleRoot({
      omitCharacterMetadata: false,
      omitPromptsRoot: true
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/prompts\.root|prompts/i);
  });
});
