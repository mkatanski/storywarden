import { mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { loadSystemModule } from './system-module.loader';
import { inspectSystemModule } from './system-module-inspection';
import { checkSystemModuleRoot } from '../application/authoring/module-check';
import {
  createModuleRoot,
  createRuleFileLines,
  writeCadenceDefinitions,
  writeResolutionProfiles
} from '../testing/module-loader-fixtures';
import { builtInAdvancementProviders, builtInModuleCheck } from '../testing/providers';

/** Makes `examples` something the authoring checker rejects, so any read of it would surface. */
const unreadableExamples = {
  'an escaping symlink': (moduleRoot: string) => {
    const outsideDir = mkdtempSync(path.join(os.tmpdir(), 'module-loader-outside-'));

    writeFileSync(
      path.join(outsideDir, 'malformed.yaml'),
      ['id: malformed', 'kind: resolution', 'request: ['].join('\n')
    );
    symlinkSync(outsideDir, path.join(moduleRoot, 'examples'));
  },
  'a plain file': (moduleRoot: string) => {
    writeFileSync(path.join(moduleRoot, 'examples'), 'not a directory');
  }
};

describe('inspectSystemModule and loadSystemModule', () => {
  it.each(Object.entries(unreadableExamples))(
    'never read the authoring-only examples path, even when it is %s',
    (_label, makeExamples) => {
      const moduleRoot = createModuleRoot({ effectsDocumentLines: ['effects: []'] });
      const root = pathToFileURL(moduleRoot + path.sep);

      makeExamples(moduleRoot);

      expect(checkSystemModuleRoot(root, builtInModuleCheck).diagnostics).toEqual([
        expect.objectContaining({ code: 'module_directory_invalid', file: 'examples' })
      ]);

      const inspection = inspectSystemModule(root, builtInAdvancementProviders);

      expect(inspection.diagnostics).toEqual([]);
      expect(inspection.module).toBeDefined();
      expect(inspection.module).not.toHaveProperty('examples');
      expect(loadSystemModule(root, builtInAdvancementProviders)).toMatchObject({
        id: inspection.module?.id
      });
    }
  );
});

describe('loadSystemModule', () => {
  it('rejects malformed character schema documents', () => {
    const moduleRoot = createModuleRoot({
      characterSchemaLines: ['type: prompt_assisted']
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/Invalid schema\.character JSON Schema/i);
  });

  it('rejects malformed character creation documents', () => {
    const moduleRoot = createModuleRoot({
      characterCreationLines: ['type: prompt_assisted', 'steps:', '  not-an-array: true']
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/Invalid character\.creation document/i);
  });

  it('rejects invalid character mapping resource path pointers before runtime use', () => {
    const moduleRoot = createModuleRoot({
      extraCharacterLines: ['    resourcePaths:', '      stamina: not-a-pointer']
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/invalid json pointer/i);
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

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/invalid json pointer/i);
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

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/target/i);
  });

  it('rejects empty authoring pointers before runtime use', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraCharacterLines: ['    resourcePaths:', '      stamina: ""']
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/expected string to have >=1 characters/i);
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

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/resolution profile/i);
  });

  it('rejects a resolution profile whose path names a parameter the profile does not declare', () => {
    const moduleRoot = createModuleRoot({
      extraTopLevelLines: ['resolution:', '  profiles: resolution/profiles.yaml']
    });
    const root = pathToFileURL(moduleRoot + path.sep);

    writeResolutionProfiles(moduleRoot, [
      'profiles:',
      '  - id: saving_throw',
      '    kind: save',
      '    parameters:',
      '      - name: ability',
      '        kind: enum',
      '        values: [strength, wisdom]',
      '    modifier:',
      '      terms:',
      '        - label: Saving throw total',
      '          source: derived_cache',
      '          scope: actor',
      '          path: /saves/{abilty}/total'
    ]);

    const message =
      'Resolution profile saving_throw: path /saves/{abilty}/total names {abilty}, which is not a declared parameter';

    expect(checkSystemModuleRoot(root, builtInModuleCheck).diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_resolution_invalid',
          message: expect.stringContaining(message)
        })
      ])
    );
    expect(() => loadSystemModule(root, builtInAdvancementProviders)).toThrow(message);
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

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/completion recovery/i);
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

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/step_count/i);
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

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrow(/duplicate rule id/i);
  });
});
