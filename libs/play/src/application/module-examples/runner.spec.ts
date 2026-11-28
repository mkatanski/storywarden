import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  REPO_SYSTEMS_ROOT,
  builtInAdvancementProviders,
  loadSystemModule
} from '@storywarden/game-systems/testing';
import { loadModuleExampleEntries, loadModuleExamples } from '@storywarden/game-systems';
import { runModuleExamples } from './runner';

function createExamplesDir() {
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-examples-'));
  const examplesDir = path.join(rootDir, 'examples');

  mkdirSync(examplesDir, { recursive: true });

  return examplesDir;
}

describe('module examples', () => {
  it('loads authoring-only resolution examples and executes them against real services', async () => {
    const system = loadSystemModule(
      new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const examplesDir = createExamplesDir();

    writeFileSync(
      path.join(examplesDir, 'passive_watch.yaml'),
      [
        'id: passive_watch',
        'kind: resolution',
        'ruleIds:',
        '  - ability_checks',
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
        '    derivedCache:',
        '      checks:',
        '        stealth:',
        '          total: 5',
        '          passive: 15',
        'request:',
        '  method: check',
        '  payload:',
        '    profileId: stealth',
        '    actorSubject:',
        '      kind: character',
        '      id: scout_1',
        '    actor:',
        '      source: passive',
        '      reasonCode: passive_threshold_met',
        '    target:',
        '      kind: dc',
        '      value: 14',
        '      visibility: hidden',
        'expect:',
        '  classification: success',
        '  total: 15',
        '  reasonCode: passive_threshold_met'
      ].join('\n'),
      'utf8'
    );

    const examples = loadModuleExamples(examplesDir);
    const results = await runModuleExamples(system, examples, REPO_SYSTEMS_ROOT);

    expect(examples).toHaveLength(1);
    expect(results).toEqual([
      expect.objectContaining({
        id: 'passive_watch',
        ok: true
      })
    ]);
  });

  it('runs all approved example kinds from the richer reference module', async () => {
    const system = loadSystemModule(
      new URL('../../../../../systems/reference-adventure/0.1.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const examplesDir = fileURLToPath(
      new URL('../../../../../systems/reference-adventure/0.1.0/examples/', import.meta.url)
    );
    const examples = loadModuleExamples(examplesDir);
    const results = await runModuleExamples(system, examples, REPO_SYSTEMS_ROOT);

    expect(examples).toHaveLength(9);
    expect(new Set(examples.map((example) => example.kind))).toEqual(
      new Set(['character', 'resolution', 'resource', 'effect', 'recovery', 'cadence'])
    );
    expect(results).toHaveLength(9);
    expect(results.every((result) => result.ok)).toBe(true);
  });

  it('loads malformed and unsupported examples through the safe authoring path', () => {
    const examplesDir = createExamplesDir();

    writeFileSync(
      path.join(examplesDir, 'unsupported.yaml'),
      ['id: unsupported', 'kind: action', 'expect: {}'].join('\n'),
      'utf8'
    );
    writeFileSync(
      path.join(examplesDir, 'malformed.yaml'),
      ['id: malformed', 'kind: resolution', 'request: ['].join('\n'),
      'utf8'
    );

    const entries = loadModuleExampleEntries(examplesDir);

    expect(entries).toHaveLength(2);
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fileName: 'unsupported.yaml',
          ok: false
        }),
        expect.objectContaining({
          fileName: 'malformed.yaml',
          ok: false
        })
      ])
    );
  });

  it('rejects missing required example request ids through the safe authoring path', () => {
    const examplesDir = createExamplesDir();

    writeFileSync(
      path.join(examplesDir, 'missing_resolution.yaml'),
      [
        'id: missing_resolution',
        'kind: resolution',
        'request:',
        '  method: check',
        '  payload:',
        '    actor:',
        '      source: passive',
        '      reasonCode: missing_resolution',
        'expect: {}'
      ].join('\n'),
      'utf8'
    );
    writeFileSync(
      path.join(examplesDir, 'missing_resource.yaml'),
      [
        'id: missing_resource',
        'kind: resource',
        'request:',
        '  method: spend',
        '  payload:',
        '    amount: 1',
        'expect: {}'
      ].join('\n'),
      'utf8'
    );
    writeFileSync(
      path.join(examplesDir, 'missing_effect_remove.yaml'),
      [
        'id: missing_effect_remove',
        'kind: effect',
        'request:',
        '  method: remove',
        '  payload: {}',
        'expect: {}'
      ].join('\n'),
      'utf8'
    );
    writeFileSync(
      path.join(examplesDir, 'missing_effect_apply.yaml'),
      [
        'id: missing_effect_apply',
        'kind: effect',
        'request:',
        '  method: apply',
        '  payload:',
        '    state: {}',
        'expect: {}'
      ].join('\n'),
      'utf8'
    );
    writeFileSync(
      path.join(examplesDir, 'missing_recovery.yaml'),
      [
        'id: missing_recovery',
        'kind: recovery',
        'request:',
        '  method: apply',
        '  payload:',
        '    characterId: scout_1',
        '    recoveryId: wind_down',
        'expect: {}'
      ].join('\n'),
      'utf8'
    );
    writeFileSync(
      path.join(examplesDir, 'missing_cadence_subjects.yaml'),
      [
        'id: missing_cadence_subjects',
        'kind: cadence',
        'request:',
        '  command:',
        '    kind: start_rest',
        '    restKindId: breather',
        'expect: {}'
      ].join('\n'),
      'utf8'
    );

    const entries = loadModuleExampleEntries(examplesDir);

    expect(entries).toHaveLength(6);
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fileName: 'missing_resolution.yaml',
          ok: false,
          kind: 'schema',
          errorMessage: expect.stringContaining('profileId')
        }),
        expect.objectContaining({
          fileName: 'missing_resource.yaml',
          ok: false,
          kind: 'schema',
          errorMessage: expect.stringContaining('characterId')
        }),
        expect.objectContaining({
          fileName: 'missing_effect_remove.yaml',
          ok: false,
          kind: 'schema',
          errorMessage: expect.stringContaining('effectStateId')
        }),
        expect.objectContaining({
          fileName: 'missing_effect_apply.yaml',
          ok: false,
          kind: 'schema',
          errorMessage: expect.stringContaining('characterId')
        }),
        expect.objectContaining({
          fileName: 'missing_recovery.yaml',
          ok: false,
          kind: 'schema',
          errorMessage: expect.stringContaining('context')
        }),
        expect.objectContaining({
          fileName: 'missing_cadence_subjects.yaml',
          ok: false,
          kind: 'schema',
          errorMessage: expect.stringContaining('subjects')
        })
      ])
    );
  });

  it('rejects missing runtime-required attack and contest fields through the safe authoring path', () => {
    const examplesDir = createExamplesDir();

    writeFileSync(
      path.join(examplesDir, 'missing_attack_target.yaml'),
      [
        'id: missing_attack_target',
        'kind: resolution',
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
        '  method: attack',
        '  payload:',
        '    profileId: blade_strike',
        '    actorSubject:',
        '      kind: character',
        '      id: scout_1',
        '    actor:',
        '      source: passive',
        '      reasonCode: missing_attack_target',
        'expect: {}'
      ].join('\n'),
      'utf8'
    );
    writeFileSync(
      path.join(examplesDir, 'missing_contest_opponent_character_id.yaml'),
      [
        'id: missing_contest_opponent_character_id',
        'kind: resolution',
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
        '  - id: rival_1',
        '    role: opponent',
        '    moduleSheet:',
        '      identity:',
        '        name: Rell',
        '        archetype: Rival',
        '      narrative:',
        '        origin: Road camp',
        '      mechanics:',
        '        core:',
        '          focus: awareness',
        'request:',
        '  method: contest',
        '  payload:',
        '    profileId: scramble_contest',
        '    actorSubject:',
        '      kind: character',
        '      id: scout_1',
        '    actor:',
        '      source: passive',
        '      reasonCode: missing_contest_opponent_character_id',
        '    opponent:',
        '      source: passive',
        '      reasonCode: missing_contest_opponent_character_id',
        'expect: {}'
      ].join('\n'),
      'utf8'
    );

    const entries = loadModuleExampleEntries(examplesDir);

    expect(entries).toHaveLength(2);
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fileName: 'missing_attack_target.yaml',
          ok: false,
          kind: 'schema',
          errorMessage: expect.stringContaining('opponentSubject')
        }),
        expect.objectContaining({
          fileName: 'missing_contest_opponent_character_id.yaml',
          ok: false,
          kind: 'schema',
          errorMessage: expect.stringContaining('opponentSubject')
        })
      ])
    );
  });

  it('rejects non-character example subjects through the safe authoring path', () => {
    const examplesDir = createExamplesDir();

    writeFileSync(
      path.join(examplesDir, 'non_character_subject.yaml'),
      [
        'id: non_character_subject',
        'kind: resolution',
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
        '    profileId: vigilance',
        '    actorSubject:',
        '      kind: encounter_entity',
        '      id: scout_1',
        '    actor:',
        '      source: passive',
        '      reasonCode: non_character_subject',
        '    target:',
        '      kind: dc',
        '      value: 14',
        '      visibility: hidden',
        'expect: {}'
      ].join('\n'),
      'utf8'
    );

    const entries = loadModuleExampleEntries(examplesDir);

    expect(entries).toEqual([
      expect.objectContaining({
        fileName: 'non_character_subject.yaml',
        ok: false,
        kind: 'schema',
        errorMessage: expect.stringContaining('character')
      })
    ]);
  });

  it('rejects duplicate example character ids through the safe authoring path', () => {
    const examplesDir = createExamplesDir();

    writeFileSync(
      path.join(examplesDir, 'duplicate_characters.yaml'),
      [
        'id: duplicate_characters',
        'kind: resolution',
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
        '  - id: scout_1',
        '    role: opponent',
        '    moduleSheet:',
        '      identity:',
        '        name: Shade',
        '        archetype: Scout',
        '      narrative:',
        '        origin: Road camp',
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
        '      reasonCode: duplicate_characters',
        '    target:',
        '      kind: dc',
        '      value: 14',
        '      visibility: hidden',
        'expect: {}'
      ].join('\n'),
      'utf8'
    );

    const entries = loadModuleExampleEntries(examplesDir);

    expect(entries).toHaveLength(1);
    expect(entries).toEqual([
      expect.objectContaining({
        fileName: 'duplicate_characters.yaml',
        ok: false,
        kind: 'schema',
        errorMessage: expect.stringContaining('Duplicate example character id "scout_1"')
      })
    ]);
  });

  it('isolates runtime failures per example instead of aborting the batch', async () => {
    const system = loadSystemModule(
      new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );

    const results = await runModuleExamples(
      system,
      [
        {
          id: 'good_resolution',
          kind: 'resolution',
          ruleIds: ['ability_checks'],
          characters: [
            {
              id: 'scout_1',
              role: 'actor',
              moduleSheet: {
                identity: { name: 'Nim', archetype: 'Scout' },
                narrative: { origin: 'Road camp' },
                mechanics: { core: { focus: 'awareness' } }
              },
              derivedCache: {
                checks: {
                  stealth: {
                    total: 5,
                    passive: 15
                  }
                }
              }
            }
          ],
          request: {
            method: 'check',
            payload: {
              profileId: 'stealth',
              actorSubject: { kind: 'character', id: 'scout_1' },
              actor: {
                source: 'passive',
                reasonCode: 'passive_threshold_met'
              },
              target: {
                kind: 'dc',
                value: 14,
                visibility: 'hidden'
              }
            }
          },
          expect: {
            classification: 'success',
            total: 15,
            reasonCode: 'passive_threshold_met'
          }
        },
        {
          id: 'bad_resource_spend',
          kind: 'resource',
          ruleIds: ['ability_checks'],
          characters: [
            {
              id: 'scout_2',
              role: 'actor',
              moduleSheet: {
                identity: { name: 'Nim', archetype: 'Scout' },
                narrative: { origin: 'Road camp' },
                mechanics: { core: { focus: 'awareness' } }
              },
              derivedCache: {}
            }
          ],
          request: {
            method: 'spend',
            payload: {
              characterId: 'scout_2',
              resourceId: 'stamina',
              amount: 99,
              reasonCode: 'overreach'
            }
          },
          expect: {
            resourceId: 'stamina',
            changeKind: 'spent'
          }
        }
      ],
      REPO_SYSTEMS_ROOT
    );

    expect(results).toHaveLength(2);
    expect(results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'good_resolution',
          ok: true
        }),
        expect.objectContaining({
          id: 'bad_resource_spend',
          ok: false,
          actual: expect.objectContaining({
            error: expect.objectContaining({
              message: expect.stringContaining('Cannot spend 99 from stamina')
            })
          })
        })
      ])
    );
  });
});
