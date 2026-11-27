import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { hasModuleErrors } from '#domains/game-system/diagnostics.js';
import { loadSystemModule } from '#domains/game-system/module-loader.js';
import { checkSystemModuleRoot } from '#use-cases/authoring/checker.js';
import {
  createBrokenModuleRoot,
  createModuleRootWithExamples
} from './support/module-check-fixtures.js';

function createModuleRootWithBrokenStateDefinitionsAndExamples(
  exampleFiles: Record<string, string>
) {
  const rootDir = createModuleRootWithExamples(exampleFiles);

  writeFileSync(
    path.join(rootDir, 'schema', 'resources.yaml'),
    ['resources: ['].join('\n'),
    'utf8'
  );

  return rootDir;
}

describe('module diagnostics', () => {
  it('still reports malformed example documents when state definitions fail to load', () => {
    const rootDir = createBrokenModuleRoot();
    mkdirSync(path.join(rootDir, 'examples'), { recursive: true });
    writeFileSync(
      path.join(rootDir, 'examples', 'malformed.yaml'),
      ['id: malformed', 'kind: resolution', 'request: ['].join('\n')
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
        '    actorSubject:',
        '      kind: character',
        '      id: scout_1',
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

  it('keeps examples authoring-only and outside module.yaml', () => {
    const system = loadSystemModule(
      new URL('../../../systems/example-fantasy/0.2.0/', import.meta.url)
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
        '    actorSubject:',
        '      kind: character',
        '      id: missing_character',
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
          message: expect.stringContaining('Unknown resolution actorSubject')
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
        '    actorSubject:',
        '      kind: character',
        '      id: scout_1',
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
          message: expect.stringContaining('subjects')
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('returns diagnostics instead of throwing for malformed example documents', () => {
    const rootDir = createModuleRootWithExamples({
      'malformed.yaml': ['id: malformed', 'kind: resolution', 'request: ['].join('\n')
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
});
