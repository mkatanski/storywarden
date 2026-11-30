import { describe, expect, it } from 'vitest';
import type { CheckProfileOf } from './check.types';
import { evaluateSummedValue } from './summed-value-evaluator';
import { ProfileArguments } from './value-objects/profile-arguments';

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

const skillCheck: CheckProfileOf<'check'> = {
  id: 'skill_check',
  kind: 'check',
  parameters: [{ name: 'skill', kind: 'enum', values: ['stealth', 'athletics'] }],
  modifier: {
    terms: [
      {
        label: 'Skill total',
        source: 'derived_cache',
        scope: 'actor',
        path: '/checks/{skill}/total'
      }
    ]
  }
};

/** The arguments of a request whose profile has no parameters. */
const noArguments = ProfileArguments.of({ ...skillCheck, parameters: [] }, undefined);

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
        { actor, opponent: null, profileArguments: noArguments }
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
        { actor, opponent: null, profileArguments: noArguments }
      ).total
    ).toBe(7);
  });

  it("reads a term's path with its placeholders filled by the request's arguments", () => {
    expect(
      evaluateSummedValue(skillCheck.modifier, {
        actor,
        opponent: null,
        profileArguments: ProfileArguments.of(skillCheck, { skill: 'stealth' })
      })
    ).toEqual({
      total: 5,
      modifiers: [{ label: 'Skill total', value: 5, source: 'derived_cache' }]
    });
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
          opponent: null,
          profileArguments: noArguments
        }
      )
    ).toThrow(
      'Resolution term "Null value" did not resolve to a number: the actor\'s derived_cache holds no number at /checks/stealth/total'
    );
  });

  it('names the filled path and the arguments of a term that reads no number', () => {
    expect(() =>
      evaluateSummedValue(skillCheck.modifier, {
        actor,
        opponent: null,
        profileArguments: ProfileArguments.of(skillCheck, { skill: 'athletics' })
      })
    ).toThrow(
      'Resolution term "Skill total" did not resolve to a number: the actor\'s derived_cache holds no number at /checks/athletics/total (profileArguments: skill=athletics)'
    );
  });
});
