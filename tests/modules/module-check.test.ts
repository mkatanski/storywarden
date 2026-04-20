import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { formatModuleDiagnostics, hasModuleErrors } from '../../src/modules/diagnostics.js';
import { loadSystemModule } from '../../src/modules/module-loader.js';
import {
  checkInstalledModules,
  checkSystemModuleRoot,
  formatModuleCheckRun,
  parseModuleTarget
} from '../../src/modules/checker.js';
import { main as runModuleCheckCli } from '../../src/module-check-cli.js';

function createBrokenModuleRoot() {
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-'));

  mkdirSync(path.join(rootDir, 'schema'), { recursive: true });
  mkdirSync(path.join(rootDir, 'prompts'), { recursive: true });

  writeFileSync(
    path.join(rootDir, 'module.yaml'),
    [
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
      '  mode: declarative'
    ].join('\n')
  );

  return rootDir;
}

function writeModuleManifest(rootDir: string, lines: string[]) {
  writeFileSync(path.join(rootDir, 'module.yaml'), lines.join('\n'));
}

function createMalformedCreationModuleRoot() {
  const rootDir = createBrokenModuleRoot();

  mkdirSync(path.join(rootDir, 'creation'), { recursive: true });
  writeFileSync(
    path.join(rootDir, 'creation', 'character.yaml'),
    [
      'type: prompt_assisted',
      'steps: ['
    ].join('\n')
  );

  return rootDir;
}

function createModuleRootWithExamples(exampleFiles: Record<string, string>) {
  const sourceRoot = fileURLToPath(
    new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-examples-'));

  cpSync(sourceRoot, rootDir, { recursive: true });
  mkdirSync(path.join(rootDir, 'examples'), { recursive: true });

  for (const [fileName, contents] of Object.entries(exampleFiles)) {
    writeFileSync(path.join(rootDir, 'examples', fileName), contents, 'utf8');
  }

  return rootDir;
}

function createModuleRootWithBrokenStateDefinitionsAndExamples(
  exampleFiles: Record<string, string>
) {
  const rootDir = createModuleRootWithExamples(exampleFiles);

  writeFileSync(
    path.join(rootDir, 'schema', 'resources.yaml'),
    [
      'resources: ['
    ].join('\n'),
    'utf8'
  );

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
      pathToFileURL(createBrokenModuleRoot() + path.sep)
    );

    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
    expect(formatModuleDiagnostics(result.diagnostics)).toContain('schema/missing-character.yaml');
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

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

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

  it('returns structured diagnostics for malformed character creation documents', () => {
    const result = checkSystemModuleRoot(
      pathToFileURL(createMalformedCreationModuleRoot() + path.sep)
    );

    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
    expect(formatModuleDiagnostics(result.diagnostics)).toContain('creation/character.yaml');
  });

  it('still reports malformed example documents when state definitions fail to load', () => {
    const rootDir = createBrokenModuleRoot();
    mkdirSync(path.join(rootDir, 'examples'), { recursive: true });
    writeFileSync(
      path.join(rootDir, 'examples', 'malformed.yaml'),
      [
        'id: malformed',
        'kind: resolution',
        'request: ['
      ].join('\n')
    );

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_example_invalid',
          file: 'examples/malformed.yaml'
        })
      ])
    );
  });

  it('still validates rule and resolution references when state definitions fail to load', () => {
    const rootDir = createModuleRootWithBrokenStateDefinitionsAndExamples({
      'partial_reference.yaml': [
        'id: partial_reference',
        'kind: resolution',
        'ruleIds:',
        '  - missing_rule',
        'characters:',
        '  - id: scout_1',
        '    role: actor',
        '    moduleSheet:',
        '      identity:',
        '        name: Nim',
        '        archetype: Scout',
        '      narrative:',
        '        origin: Road camp',
        '      mechanics:',
        '        core:',
        '          focus: awareness',
        'request:',
        '  method: check',
        '  payload:',
        '    profileId: missing_profile',
        '    actorCharacterId: scout_1',
        '    actor:',
        '      source: passive',
        '      reasonCode: partial_reference',
        '    target:',
        '      kind: dc',
        '      value: 14',
        '      visibility: hidden',
        'expect:',
        '  classification: success'
      ].join('\n')
    });

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_example_invalid',
          file: 'examples/partial_reference.yaml',
          message: expect.stringContaining('Unknown rule id "missing_rule"')
        }),
        expect.objectContaining({
          code: 'module_example_invalid',
          file: 'examples/partial_reference.yaml',
          message: expect.stringContaining('Unknown resolution profile id "missing_profile"')
        })
      ])
    );
  });

  it('still reports cadence-to-resolution linkage when state definitions fail to load', () => {
    const rootDir = createModuleRootWithBrokenStateDefinitionsAndExamples({});

    writeFileSync(
      path.join(rootDir, 'cadence', 'definitions.yaml'),
      [
        'initiative:',
        '  mode: profile',
        '  profileId: missing_profile',
        'counters:',
        '  - id: round',
        'actionSlots: []',
        'travelPaces: []',
        'restKinds: []'
      ].join('\n'),
      'utf8'
    );

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_character_state_invalid',
          file: 'schema/resources.yaml'
        }),
        expect.objectContaining({
          code: 'module_cadence_invalid',
          message: expect.stringContaining('missing_profile')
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
    expect(hasModuleErrors([
      {
        severity: 'error',
        code: 'module_missing_file',
        message: 'Missing required file',
        file: 'schema/character.yaml',
        rootDir: '/tmp/example-fantasy/0.2.0'
      }
    ])).toBe(true);
  });

  it('keeps examples authoring-only and outside module.yaml', () => {
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );

    expect(system).not.toHaveProperty('examples');
  });

  it('surfaces invalid example references through the shared module-check path', () => {
    const rootDir = createModuleRootWithExamples({
      'bad_reference.yaml': [
        'id: bad_reference',
        'kind: resolution',
        'ruleIds:',
        '  - missing_rule',
        'characters:',
        '  - id: scout_1',
        '    role: actor',
        '    moduleSheet:',
        '      identity:',
        '        name: Nim',
        '        archetype: Scout',
        '      narrative:',
        '        origin: Road camp',
        '      mechanics:',
        '        core:',
        '          focus: awareness',
        'request:',
        '  method: check',
        '  payload:',
        '    profileId: missing_profile',
        '    actorCharacterId: missing_character',
        '    actor:',
        '      source: passive',
        '      reasonCode: invalid_reference',
        '    target:',
        '      kind: dc',
        '      value: 14',
        '      visibility: hidden',
        'expect:',
        '  classification: success'
      ].join('\n')
    });

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_example_invalid',
          file: 'examples/bad_reference.yaml',
          message: expect.stringContaining('Unknown resolution actorCharacterId')
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('validates bundled example character sheets through the shared module-check path', () => {
    const rootDir = createModuleRootWithExamples({
      'bad_sheet.yaml': [
        'id: bad_sheet',
        'kind: resolution',
        'characters:',
        '  - id: scout_1',
        '    role: actor',
        '    moduleSheet:',
        '      identity:',
        '        name: Nim',
        '        archetype: Scout',
        '      mechanics:',
        '        core:',
        '          focus: awareness',
        'request:',
        '  method: check',
        '  payload:',
        '    profileId: stealth',
        '    actorCharacterId: scout_1',
        '    actor:',
        '      source: passive',
        '      reasonCode: bad_sheet',
        '    target:',
        '      kind: dc',
        '      value: 14',
        '      visibility: hidden',
        'expect: {}'
      ].join('\n')
    });

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_example_invalid',
          file: 'examples/bad_sheet.yaml',
          path: 'characters[0].moduleSheet',
          message: expect.stringContaining('Character sheet validation failed')
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('rejects malformed cadence example commands through the shared module-check path', () => {
    const rootDir = createModuleRootWithExamples({
      'bad_cadence.yaml': [
        'id: bad_cadence',
        'kind: cadence',
        'characters:',
        '  - id: scout_1',
        '    role: actor',
        '    moduleSheet:',
        '      identity:',
        '        name: Nim',
        '        archetype: Scout',
        '      narrative:',
        '        origin: Road camp',
        '      mechanics:',
        '        core:',
        '          focus: awareness',
        'request:',
        '  command:',
        '    kind: start_rest',
        '    restKindId: breather',
        'expect: {}'
      ].join('\n')
    });

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_example_invalid',
          file: 'examples/bad_cadence.yaml',
          message: expect.stringContaining('characterIds')
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('validates the richer reference module through checkInstalledModules', () => {
    const result = checkInstalledModules({
      systemsRoot: new URL('../../systems/', import.meta.url),
      target: parseModuleTarget('reference-adventure@0.1.0')
    });

    expect(result.hasErrors).toBe(false);
    expect(result.modules).toHaveLength(1);
    expect(result.modules[0]).toMatchObject({
      id: 'reference-adventure',
      version: '0.1.0'
    });
    expect(formatModuleCheckRun(result)).toContain('reference-adventure@0.1.0');
  });

  it('formats the installed module check output with both bundled modules', () => {
    const result = checkInstalledModules({
      systemsRoot: new URL('../../systems/', import.meta.url)
    });

    expect(formatModuleCheckRun(result)).toContain('reference-adventure@0.1.0');
    expect(formatModuleCheckRun(result)).toContain('example-fantasy@0.2.0');
  });

  it('returns diagnostics instead of throwing for malformed example documents', () => {
    const rootDir = createModuleRootWithExamples({
      'malformed.yaml': [
        'id: malformed',
        'kind: resolution',
        'request: ['
      ].join('\n')
    });

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_example_invalid',
          file: 'examples/malformed.yaml'
        })
      ])
    );
  });

  it('normalizes malformed CLI target input', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const originalExitCode = process.exitCode;
    process.exitCode = undefined;

    await runModuleCheckCli(['example-fantasy@']);

    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('module_target_invalid')
    );
    expect(process.exitCode).toBe(1);

    errorSpy.mockRestore();
    process.exitCode = originalExitCode;
  });
});
