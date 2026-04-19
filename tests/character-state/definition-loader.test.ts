import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadCharacterStateDefinitions } from '../../src/character-state/definition-loader.js';

function writeDefinitionFiles(resourcesYaml: string, effectsYaml: string) {
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'character-state-definitions-'));
  const resourcesPath = path.join(rootDir, 'resources.yaml');
  const effectsPath = path.join(rootDir, 'effects.yaml');

  writeFileSync(resourcesPath, resourcesYaml, 'utf8');
  writeFileSync(effectsPath, effectsYaml, 'utf8');

  return { resourcesPath, effectsPath };
}

describe('loadCharacterStateDefinitions', () => {
  it('parses resource, recovery, and effect definitions from the example module', () => {
    const resourcesPath = fileURLToPath(
      new URL('../../systems/example-fantasy/0.2.0/schema/resources.yaml', import.meta.url)
    );
    const effectsPath = fileURLToPath(
      new URL('../../systems/example-fantasy/0.2.0/schema/effects.yaml', import.meta.url)
    );

    const definitions = loadCharacterStateDefinitions({
      resourcesPath,
      effectsPath
    });

    expect(definitions.resources.resources).toEqual([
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
    expect(definitions.resources.recoveries).toEqual([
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
    expect(definitions.effects.effects).toEqual([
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

  it('allows empty runtime resource and effect definition documents', () => {
    const { resourcesPath, effectsPath } = writeDefinitionFiles(
      [
        'resources: []',
        'recoveries: []'
      ].join('\n'),
      ['effects: []'].join('\n')
    );

    expect(
      loadCharacterStateDefinitions({
        resourcesPath,
        effectsPath
      })
    ).toEqual({
      resources: {
        resources: [],
        recoveries: []
      },
      effects: {
        effects: []
      }
    });
  });

  it('rejects duplicate resource ids', () => {
    const { resourcesPath, effectsPath } = writeDefinitionFiles(
      [
        'resources:',
        '  - id: " stamina "',
        '    visibility: public',
        '    initialValue:',
        '      kind: fixed',
        '      value: 6',
        '    maxValue:',
        '      kind: fixed',
        '      value: 6',
        '  - id: stamina',
        '    visibility: public',
        '    initialValue:',
        '      kind: fixed',
        '      value: 3',
        '    maxValue:',
        '      kind: fixed',
        '      value: 3',
        'recoveries: []'
      ].join('\n'),
      [
        'effects:',
        '  - id: watchful_focus',
        '    visibility: public',
        '    exclusiveBehavior: supersede',
        '    duration:',
        '      kind: indefinite'
      ].join('\n')
    );

    expect(() =>
      loadCharacterStateDefinitions({
        resourcesPath,
        effectsPath
      })
    ).toThrowError(/duplicate resource id/i);
  });

  it('rejects definition ids that are blank after trimming', () => {
    const { resourcesPath, effectsPath } = writeDefinitionFiles(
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
      ].join('\n'),
      [
        'effects:',
        '  - id: "   "',
        '    visibility: public',
        '    exclusiveBehavior: reject',
        '    duration:',
        '      kind: indefinite'
      ].join('\n')
    );

    expect(() =>
      loadCharacterStateDefinitions({
        resourcesPath,
        effectsPath
      })
    ).toThrowError(/"effects",\s*0,\s*"id"/i);
  });

  it('rejects duplicate recovery ids', () => {
    const { resourcesPath, effectsPath } = writeDefinitionFiles(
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
        'recoveries:',
        '  - id: breather',
        '    requirements:',
        '      minimumElapsed:',
        '        unit: minute',
        '        amount: 10',
        '      interruptionsInvalidate: true',
        '  - id: breather',
        '    requirements:',
        '      minimumElapsed:',
        '        unit: minute',
        '        amount: 5',
        '      interruptionsInvalidate: false'
      ].join('\n'),
      [
        'effects:',
        '  - id: watchful_focus',
        '    visibility: public',
        '    exclusiveBehavior: supersede',
        '    duration:',
        '      kind: indefinite'
      ].join('\n')
    );

    expect(() =>
      loadCharacterStateDefinitions({
        resourcesPath,
        effectsPath
      })
    ).toThrowError(/duplicate recovery id/i);
  });

  it('rejects duplicate effect ids', () => {
    const { resourcesPath, effectsPath } = writeDefinitionFiles(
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
      ].join('\n'),
      [
        'effects:',
        '  - id: watchful_focus',
        '    visibility: public',
        '    exclusiveBehavior: supersede',
        '    duration:',
        '      kind: indefinite',
        '  - id: watchful_focus',
        '    visibility: public',
        '    exclusiveBehavior: reject',
        '    duration:',
        '      kind: indefinite'
      ].join('\n')
    );

    expect(() =>
      loadCharacterStateDefinitions({
        resourcesPath,
        effectsPath
      })
    ).toThrowError(/duplicate effect id/i);
  });

  it('rejects invalid character_pointer.path values', () => {
    const { resourcesPath, effectsPath } = writeDefinitionFiles(
      [
        'resources:',
        '  - id: stamina',
        '    visibility: public',
        '    initialValue:',
        '      kind: character_pointer',
        '      source: module_sheet',
        '      path: not-a-pointer',
        '    maxValue:',
        '      kind: fixed',
        '      value: 6',
        'recoveries: []'
      ].join('\n'),
      [
        'effects:',
        '  - id: watchful_focus',
        '    visibility: public',
        '    exclusiveBehavior: reject',
        '    duration:',
        '      kind: indefinite'
      ].join('\n')
    );

    expect(() =>
      loadCharacterStateDefinitions({
        resourcesPath,
        effectsPath
      })
    ).toThrowError(/invalid json pointer/i);
  });

  it('rejects unresolved recovery resource references', () => {
    const { resourcesPath, effectsPath } = writeDefinitionFiles(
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
        'recoveries:',
        '  - id: breather',
        '    requirements:',
        '      minimumElapsed:',
        '        unit: minute',
        '        amount: 10',
        '      interruptionsInvalidate: true',
        '    resourceChanges:',
        '      - resourceId: missing_resource',
        '        mode: restore_to_max'
      ].join('\n'),
      [
        'effects:',
        '  - id: watchful_focus',
        '    visibility: public',
        '    exclusiveBehavior: supersede',
        '    duration:',
        '      kind: indefinite'
      ].join('\n')
    );

    expect(() =>
      loadCharacterStateDefinitions({
        resourcesPath,
        effectsPath
      })
    ).toThrowError(/resourceChanges.*missing_resource/i);
  });

  it('rejects unresolved recovery effect references', () => {
    const { resourcesPath, effectsPath } = writeDefinitionFiles(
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
        'recoveries:',
        '  - id: breather',
        '    requirements:',
        '      minimumElapsed:',
        '        unit: minute',
        '        amount: 10',
        '      interruptionsInvalidate: true',
        '    effectChanges:',
        '      - effectId: missing_effect',
        '        mode: remove_active'
      ].join('\n'),
      [
        'effects:',
        '  - id: watchful_focus',
        '    visibility: public',
        '    exclusiveBehavior: supersede',
        '    duration:',
        '      kind: indefinite'
      ].join('\n')
    );

    expect(() =>
      loadCharacterStateDefinitions({
        resourcesPath,
        effectsPath
      })
    ).toThrowError(/effectChanges.*missing_effect/i);
  });

  it('rejects unresolved until_recovery references', () => {
    const { resourcesPath, effectsPath } = writeDefinitionFiles(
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
        'recoveries:',
        '  - id: breather',
        '    requirements:',
        '      minimumElapsed:',
        '        unit: minute',
        '        amount: 10',
        '      interruptionsInvalidate: true'
      ].join('\n'),
      [
        'effects:',
        '  - id: watchful_focus',
        '    visibility: public',
        '    exclusiveBehavior: supersede',
        '    duration:',
        '      kind: until_recovery',
        '      recoveryId: missing_recovery'
      ].join('\n')
    );

    expect(() =>
      loadCharacterStateDefinitions({
        resourcesPath,
        effectsPath
      })
    ).toThrowError(/until_recovery.*missing_recovery/i);
  });
});
