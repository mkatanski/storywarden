import { describe, expect, it } from 'vitest';
import { evaluateSummedValue } from '../../src/resolution/evaluator.js';

const actor = {
  moduleSheet: {
    mechanics: {
      abilities: {
        dex: { mod: 3 }
      }
    }
  },
  derivedCache: {
    checks: {
      stealth: { total: 5 }
    }
  }
};

describe('evaluateSummedValue', () => {
  it('sums constants, moduleSheet terms, and derivedCache terms', () => {
    expect(
      evaluateSummedValue(
        {
          terms: [
            {
              label: 'Dex mod',
              source: 'module_sheet',
              scope: 'actor',
              path: '/mechanics/abilities/dex/mod'
            },
            {
              label: 'Stealth total',
              source: 'derived_cache',
              scope: 'actor',
              path: '/checks/stealth/total'
            },
            { label: 'Flat bonus', source: 'constant', value: 2 }
          ]
        },
        { actor, opponent: null }
      )
    ).toEqual({
      total: 10,
      modifiers: [
        { label: 'Dex mod', value: 3, source: 'module_sheet' },
        { label: 'Stealth total', value: 5, source: 'derived_cache' },
        { label: 'Flat bonus', value: 2, source: 'profile' }
      ]
    });
  });

  it('uses defaults for missing pointers and rejects non-numeric values', () => {
    expect(
      evaluateSummedValue(
        {
          terms: [
            {
              label: 'Fallback',
              source: 'derived_cache',
              scope: 'actor',
              path: '/missing/value',
              default: 7
            }
          ]
        },
        { actor, opponent: null }
      ).total
    ).toBe(7);
  });

  it('throws when a resolved value is null', () => {
    expect(() =>
      evaluateSummedValue(
        {
          terms: [
            {
              label: 'Null value',
              source: 'derived_cache',
              scope: 'actor',
              path: '/checks/stealth/total',
              default: 7
            }
          ]
        },
        {
          actor: { moduleSheet: {}, derivedCache: { checks: { stealth: { total: null } } } },
          opponent: null
        }
      )
    ).toThrowError('Resolution term "Null value" did not resolve to a number');
  });
});
