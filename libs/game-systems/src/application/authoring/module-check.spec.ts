import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { formatModuleDiagnostics, hasModuleErrors } from '../../domain/module-diagnostics';
import { checkInstalledModules, checkSystemModuleRoot, parseModuleTarget } from './module-check';
import {
  createBrokenModuleRoot,
  createModuleRootWithExamples
} from '../../testing/module-check-fixtures';
import { builtInModuleCheck } from '../../testing/providers';

function writeModuleManifest(rootDir: string, lines: string[]) {
  writeFileSync(path.join(rootDir, 'module.yaml'), lines.join('\n'));
}

function createMalformedCreationModuleRoot() {
  const rootDir = createBrokenModuleRoot();

  mkdirSync(path.join(rootDir, 'creation'), { recursive: true });
  writeFileSync(
    path.join(rootDir, 'creation', 'character.yaml'),
    ['type: prompt_assisted', 'steps: ['].join('\n')
  );

  return rootDir;
}

function createModuleRootWithAdvancementDerivedStateProvider(provider: string) {
  const rootDir = createModuleRootWithExamples({});
  const modulePath = path.join(rootDir, 'module.yaml');
  const manifest = readFileSync(modulePath, 'utf8').replace(
    'capabilities:\n  families:\n    - rules_compendium_access',
    [
      'capabilities:',
      '  families:',
      '    - rules_compendium_access',
      '    - advancement_derived_actor_state',
      '  advancementDerivedActorState:',
      `    provider: ${provider}`,
      '    config: capabilities/advancement-derived-state.yaml'
    ].join('\n')
  );

  mkdirSync(path.join(rootDir, 'capabilities'), { recursive: true });
  writeFileSync(
    path.join(rootDir, 'capabilities', 'advancement-derived-state.yaml'),
    'canonicalAdvancementPath: /mechanics/advancement',
    'utf8'
  );
  writeFileSync(modulePath, manifest, 'utf8');

  return rootDir;
}

function createModuleRootWithCompendiumMissingCapability() {
  const sourceRoot = fileURLToPath(
    new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-missing-capability-'));

  cpSync(sourceRoot, rootDir, { recursive: true });

  const manifestPath = path.join(rootDir, 'module.yaml');
  const manifest = readFileSync(manifestPath, 'utf8').replace(
    'capabilities:\n  families:\n    - rules_compendium_access\n',
    ''
  );
  writeFileSync(manifestPath, manifest, 'utf8');

  return rootDir;
}

function createModuleRootWithCapabilityMissingCompendium() {
  const sourceRoot = fileURLToPath(
    new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-missing-compendium-block-'));

  cpSync(sourceRoot, rootDir, { recursive: true });

  const manifestPath = path.join(rootDir, 'module.yaml');
  const manifest = readFileSync(manifestPath, 'utf8').replace(
    [
      'compendium:',
      '  definitions: compendium/definitions.yaml',
      '  sources: compendium/sources.yaml',
      '  records:',
      '    - compendium/records.yaml',
      '  recipes: compendium/recipes.yaml',
      ''
    ].join('\n'),
    ''
  );
  writeFileSync(manifestPath, manifest, 'utf8');

  return rootDir;
}

/** A copy of `example-fantasy` whose manifest names `../en` as its default and listed locale. */
function createModuleRootWithUnsafeLocale() {
  const sourceRoot = fileURLToPath(
    new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-unsafe-locale-'));

  cpSync(sourceRoot, rootDir, { recursive: true });

  const manifestPath = path.join(rootDir, 'module.yaml');
  const manifest = readFileSync(manifestPath, 'utf8').replace(
    'defaultLocale: en\nsupportedLocales:\n  - en\n',
    'defaultLocale: ../en\nsupportedLocales:\n  - ../en\n'
  );
  writeFileSync(manifestPath, manifest, 'utf8');

  return rootDir;
}

describe('module diagnostics', () => {
  it('parses module targets with and without explicit versions', () => {
    expect(parseModuleTarget('example-fantasy')).toEqual({
      id: 'example-fantasy',
      version: undefined
    });

    expect(parseModuleTarget('example-fantasy@0.2.0')).toEqual({
      id: 'example-fantasy',
      version: '0.2.0'
    });
  });

  it('returns structured diagnostics for invalid module roots', () => {
    const result = checkSystemModuleRoot(
      pathToFileURL(createBrokenModuleRoot() + path.sep),
      builtInModuleCheck
    );

    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
    expect(formatModuleDiagnostics(result.diagnostics)).toContain('schema/missing-character.yaml');
  });

  it('accepts a character schema with an $id every time the module is checked', () => {
    const rootDir = createModuleRootWithExamples({});
    const schemaPath = path.join(rootDir, 'schema', 'character.yaml');

    writeFileSync(
      schemaPath,
      `$id: https://example.test/character.schema.json\n${readFileSync(schemaPath, 'utf8')}`,
      'utf8'
    );

    const root = pathToFileURL(rootDir + path.sep);
    const first = checkSystemModuleRoot(root, builtInModuleCheck);
    const second = checkSystemModuleRoot(root, builtInModuleCheck);

    expect(formatModuleDiagnostics(first.diagnostics)).toBe('');
    expect(formatModuleDiagnostics(second.diagnostics)).toBe('');
    expect(second.module?.id).toBe('example-fantasy');
  });

  it('surfaces duplicate capability declarations as module manifest diagnostics', () => {
    const rootDir = createBrokenModuleRoot();

    writeModuleManifest(rootDir, [
      'id: example-fantasy',
      'version: 0.2.0',
      'displayName: Example Fantasy',
      'engineVersion: 1',
      'defaultLocale: en',
      'supportedLocales:',
      '  - en',
      'schema:',
      '  character: schema/missing-character.yaml',
      '  resources: schema/resources.yaml',
      '  effects: schema/effects.yaml',
      'character:',
      '  creation: creation/character.yaml',
      '  mappings:',
      '    displayName: /identity/name',
      'rules: []',
      'prompts:',
      '  root: prompts',
      'extensions:',
      '  mode: declarative',
      'capabilities:',
      '  families:',
      '    - rules_compendium_access',
      '    - rules_compendium_access'
    ]);

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep), builtInModuleCheck);

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_manifest_invalid',
          message: expect.stringContaining(
            'Duplicate capability family id: rules_compendium_access'
          )
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('reports a manifest locale that is no single safe path segment, saying what a locale may hold', () => {
    const rule =
      'must be a locale such as en or pt-BR, of at least 2 letters, digits, dots, underscores ' +
      'and hyphens, starting with a letter or a digit';

    const result = checkSystemModuleRoot(
      pathToFileURL(createModuleRootWithUnsafeLocale() + path.sep),
      builtInModuleCheck
    );

    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: 'module_manifest_invalid',
        file: 'module.yaml',
        message: expect.stringContaining(`defaultLocale: ${rule}; supportedLocales.0: ${rule}`)
      })
    ]);
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('returns structured diagnostics for malformed character creation documents', () => {
    const result = checkSystemModuleRoot(
      pathToFileURL(createMalformedCreationModuleRoot() + path.sep),
      builtInModuleCheck
    );

    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
    expect(formatModuleDiagnostics(result.diagnostics)).toContain('creation/character.yaml');
  });

  it('requires rules_compendium_access when compendium is declared', () => {
    const rootDir = createModuleRootWithCompendiumMissingCapability();

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep), builtInModuleCheck);

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_manifest_invalid',
          file: 'module.yaml',
          message: expect.stringContaining(
            'compendium requires capabilities.families to include "rules_compendium_access"'
          )
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('rejects rules_compendium_access without a compendium block', () => {
    const rootDir = createModuleRootWithCapabilityMissingCompendium();

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep), builtInModuleCheck);

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_manifest_invalid',
          file: 'module.yaml',
          message: expect.stringContaining('rules_compendium_access requires a compendium block')
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('surfaces unknown advancement-derived-state providers during module inspection', () => {
    const result = checkSystemModuleRoot(
      pathToFileURL(
        createModuleRootWithAdvancementDerivedStateProvider('unknown_provider') + path.sep
      ),
      builtInModuleCheck
    );

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_advancement_derived_actor_state_provider_invalid',
          message: expect.stringContaining(
            'Unknown advancement-derived-state provider: unknown_provider'
          ),
          file: 'module.yaml',
          path: 'capabilities.advancementDerivedActorState.provider'
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('checks installed modules against the provider registry it is given', () => {
    const result = checkInstalledModules({
      systemsRoot: new URL('../../../../../systems/', import.meta.url),
      target: parseModuleTarget('srd5e-basic@1.0.0'),
      inspector: builtInModuleCheck.inspector,
      advancementProviders: {}
    });

    expect(result.hasErrors).toBe(true);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_advancement_derived_actor_state_provider_invalid',
          message: 'Unknown advancement-derived-state provider: srd5e_v1'
        })
      ])
    );
  });

  it('formats diagnostics in a normalized way', () => {
    const output = formatModuleDiagnostics([
      {
        severity: 'error',
        code: 'module_missing_file',
        message: 'Missing required file',
        file: 'schema/character.yaml',
        rootDir: '/tmp/example-fantasy/0.2.0'
      }
    ]);

    expect(output).toContain('ERROR');
    expect(output).toContain('module_missing_file');
    expect(output).toContain('schema/character.yaml');
    expect(
      hasModuleErrors([
        {
          severity: 'error',
          code: 'module_missing_file',
          message: 'Missing required file',
          file: 'schema/character.yaml',
          rootDir: '/tmp/example-fantasy/0.2.0'
        }
      ])
    ).toBe(true);
  });

  it('validates the richer reference module through checkInstalledModules', () => {
    const result = checkInstalledModules({
      systemsRoot: new URL('../../../../../systems/', import.meta.url),
      target: parseModuleTarget('reference-adventure@0.1.0'),
      ...builtInModuleCheck
    });

    expect(result.hasErrors).toBe(false);
    expect(result.modules).toHaveLength(1);
    expect(result.modules[0]).toMatchObject({
      id: 'reference-adventure',
      version: '0.1.0'
    });
  });

  it('checks every bundled module when no target is given', () => {
    const result = checkInstalledModules({
      systemsRoot: new URL('../../../../../systems/', import.meta.url),
      ...builtInModuleCheck
    });
    const checked = result.modules.map((module) => `${module.id}@${module.version}`);

    expect(checked).toContain('reference-adventure@0.1.0');
    expect(checked).toContain('example-fantasy@0.2.0');
  });
});
