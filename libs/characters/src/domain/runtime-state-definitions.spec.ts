import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { RecoveryDefinition } from './character-state.types';
import { RuntimeStateDefinitions } from './runtime-state-definitions';
import { UnknownDefinitionError } from './unknown-definition.error';

const breather: RecoveryDefinition = {
  id: 'breather',
  requirements: { minimumElapsed: { unit: 'minute', amount: 10 }, interruptionsInvalidate: false },
  resourceChanges: [{ resourceId: 'stamina', mode: 'restore_to_max' }],
  effectChanges: [{ effectId: 'winded', mode: 'remove_active' }]
};

function definitionsWith(recoveries: RecoveryDefinition[]) {
  return RuntimeStateDefinitions.of({
    resources: {
      resources: [
        {
          id: 'stamina',
          visibility: 'public',
          initialValue: { kind: 'fixed', value: 6 },
          maxValue: { kind: 'fixed', value: 6 }
        }
      ],
      recoveries
    },
    effects: {
      effects: [
        {
          id: 'winded',
          visibility: 'public',
          exclusiveBehavior: 'reject',
          duration: { kind: 'indefinite' }
        }
      ]
    }
  });
}

describe('RuntimeStateDefinitions', () => {
  it("finds the module's resources, effects and recoveries by id", () => {
    const definitions = definitionsWith([breather]);

    expect(definitions.resource('stamina').id).toBe('stamina');
    expect(definitions.effect('winded').id).toBe('winded');
    expect(definitions.recovery('breather')).toBe(breather);
  });

  it('refuses an id the module does not define', () => {
    const definitions = definitionsWith([breather]);

    expect(() => definitions.resource('focus')).toThrow(UnknownDefinitionError);
    expect(() => definitions.resource('focus')).toThrow('Unknown resource definition: focus');
    expect(() => definitions.effect('dazed')).toThrow('Unknown effect definition: dazed');
    expect(() => definitions.recovery('long_rest')).toThrow(
      'Unknown recovery definition: long_rest'
    );
  });

  it('refuses the first resource or effect a recovery changes that the module does not define', () => {
    expect(() => {
      definitionsWith([breather]).assertRecoveryTargetsKnown();
    }).not.toThrow();
    expect(() => {
      definitionsWith([
        { ...breather, effectChanges: [{ effectId: 'dazed', mode: 'remove_active' }] },
        {
          ...breather,
          id: 'rest',
          resourceChanges: [{ resourceId: 'focus', mode: 'restore_to_max' }]
        }
      ]).assertRecoveryTargetsKnown();
    }).toThrow('Unknown effect definition: dazed');
  });
});
