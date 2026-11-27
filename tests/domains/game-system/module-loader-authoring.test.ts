import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { loadSystemModule } from '#domains/game-system/module-loader.js';
import { inspectSystemModule } from '#domains/game-system/validation.js';
import {
  createModuleRoot,
  createRuleFileLines,
  writeCadenceDefinitions,
  writeResolutionProfiles
} from './support/module-loader-fixtures.js';

describe('loadSystemModule', () => {
  it('never reads the authoring-only examples/ directory', () => {
    const moduleRoot = createModuleRoot({ effectsDocumentLines: ['effects: []'] });

    mkdirSync(path.join(moduleRoot, 'examples'));
    writeFileSync(
      path.join(moduleRoot, 'examples', 'malformed.yaml'),
      ['id: malformed', 'kind: resolution', 'request: ['].join('\n')
    );

    const inspection = inspectSystemModule(pathToFileURL(moduleRoot + path.sep));

    expect(inspection.diagnostics).toEqual([]);
    expect(inspection.module).toBeDefined();
    expect(inspection.module).not.toHaveProperty('examples');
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
});
