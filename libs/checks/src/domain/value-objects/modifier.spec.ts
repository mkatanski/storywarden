import { describe, expect, it } from 'vitest';
import { UnresolvedTermError } from '../unresolved-term.error';
import { Modifier } from './modifier';

describe('Modifier', () => {
  it('keeps a numeric value with its label and source', () => {
    const modifier = Modifier.of('Hit bonus', 5, 'derived_cache');

    expect(modifier.amount).toBe(5);
    expect(modifier.toData()).toEqual({ label: 'Hit bonus', value: 5, source: 'derived_cache' });
    expect(Object.keys(modifier.toData())).toEqual(['label', 'value', 'source']);
  });

  it('refuses a value that is not a number, naming the term', () => {
    for (const value of [undefined, null, '5', Number.NaN, { total: 5 }]) {
      expect(() => Modifier.of('Hit bonus', value, 'module_sheet')).toThrow(
        'Resolution term "Hit bonus" did not resolve to a number'
      );
    }

    expect(() => Modifier.of('Hit bonus', '5', 'module_sheet')).toThrow(UnresolvedTermError);
  });

  it('sums modifiers, an empty list to 0', () => {
    expect(
      Modifier.total([
        Modifier.of('Proficiency', 2, 'profile'),
        Modifier.of('Strength', 3, 'module_sheet'),
        Modifier.of('Cursed', -1, 'ad_hoc')
      ])
    ).toBe(4);
    expect(Modifier.total([])).toBe(0);
  });

  it('equals a modifier with the same label, value and source', () => {
    expect(
      Modifier.of('Strength', 3, 'module_sheet').equals(Modifier.of('Strength', 3, 'module_sheet'))
    ).toBe(true);
    expect(
      Modifier.of('Strength', 3, 'module_sheet').equals(Modifier.of('Strength', 3, 'derived_cache'))
    ).toBe(false);
  });
});
