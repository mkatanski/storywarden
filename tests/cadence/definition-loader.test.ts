import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadCadenceDefinitions } from '../../src/cadence/definition-loader.js';

describe('loadCadenceDefinitions', () => {
  it('parses initiative, counters, slots, travel paces, and rest kinds', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'cadence-defs-'));
    const file = path.join(root, 'definitions.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      file,
      [
        'initiative:',
        '  mode: manual',
        '  ties: stable',
        'counters:',
        '  - id: round',
        'actionSlots:',
        '  - id: main',
        '    refreshOn:',
        '      - turn_started',
        '  - id: response',
        '    refreshOn:',
        '      - round_advanced',
        'travelPaces:',
        '  - id: steady',
        '  - id: cautious',
        'restKinds:',
        '  - id: breather',
        '    completionRecoveries:',
        '      - breather'
      ].join('\n'),
      'utf8'
    );

    expect(loadCadenceDefinitions(file)).toEqual({
      initiative: {
        mode: 'manual',
        ties: 'stable'
      },
      counters: [{ id: 'round' }],
      actionSlots: [
        { id: 'main', refreshOn: ['turn_started'] },
        { id: 'response', refreshOn: ['round_advanced'] }
      ],
      travelPaces: [{ id: 'steady' }, { id: 'cautious' }],
      restKinds: [
        {
          id: 'breather',
          completionRecoveries: ['breather']
        }
      ]
    });
  });

  it('preserves counter order so the first declared counter remains primary', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'cadence-defs-'));
    const file = path.join(root, 'definitions.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      file,
      [
        'counters:',
        '  - id: exchange',
        '  - id: round'
      ].join('\n'),
      'utf8'
    );

    expect(loadCadenceDefinitions(file).counters.map((counter) => counter.id)).toEqual([
      'exchange',
      'round'
    ]);
  });

  it('rejects duplicate cadence ids', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'cadence-defs-'));
    const file = path.join(root, 'definitions.yaml');

    mkdirSync(root, { recursive: true });
    writeFileSync(
      file,
      [
        'counters:',
        '  - id: round',
        '  - id: round',
        'actionSlots: []',
        'travelPaces: []',
        'restKinds: []'
      ].join('\n'),
      'utf8'
    );

    expect(() => loadCadenceDefinitions(file)).toThrowError(/duplicate cadence id/i);
  });
});
