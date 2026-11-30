import { describe, expect, it } from 'vitest';
import { checkProfilesDocumentSchema, type CheckProfile } from './check.types';
import {
  allowedArguments,
  profileParameterIssues,
  termPathsOf,
  type ProfileParameter
} from './profile-parameters';

function saveWith(parameters: CheckProfile['parameters'], path: string): CheckProfile {
  return {
    id: 'saving_throw',
    kind: 'save',
    ...(parameters ? { parameters } : {}),
    modifier: { terms: [{ label: 'Save', source: 'derived_cache', scope: 'actor', path }] }
  };
}

const ability: ProfileParameter = { name: 'ability', kind: 'enum', values: ['strength', 'wisdom'] };

describe('profileParameterIssues', () => {
  it('accepts placeholders that name declared parameters, and paths without any', () => {
    expect(profileParameterIssues(saveWith([ability], '/saves/{ability}/total'))).toEqual([]);
    expect(profileParameterIssues(saveWith(undefined, '/saves/default/total'))).toEqual([]);
  });

  it('reports a placeholder that names no declared parameter', () => {
    expect(profileParameterIssues(saveWith(undefined, '/saves/{ability}/total'))).toEqual([
      'path /saves/{ability}/total names {ability}, which is not a declared parameter'
    ]);
    expect(profileParameterIssues(saveWith([ability], '/saves/{abilty}/{ability}/total'))).toEqual([
      'path /saves/{abilty}/{ability}/total names {abilty}, which is not a declared parameter'
    ]);
  });

  it('reports a malformed placeholder, and one that shares its path segment', () => {
    const malformed = (path: string) =>
      `path ${path} has a malformed placeholder; a placeholder is a whole path segment, /{name}/, with a parameter's name`;

    for (const path of [
      '/saves/{ability/{ability}',
      '/saves/{Ability}/{ability}',
      // Two arguments, or an argument and text, could join into one segment such as
      // `constructor`, which the pointer rules refuse.
      '/saves/{ability}{ability}',
      '/saves/__{ability}__'
    ]) {
      expect(profileParameterIssues(saveWith([ability], path))).toEqual([malformed(path)]);
    }
  });

  it('reports a parameter that no path uses, one declared twice and a value listed twice', () => {
    expect(
      profileParameterIssues(
        saveWith(
          [
            { name: 'ability', kind: 'enum', values: ['wisdom', 'wisdom'] },
            { name: 'ability', kind: 'id' },
            { name: 'weapon', kind: 'id' }
          ],
          '/saves/{ability}/total'
        )
      )
    ).toEqual([
      'parameter ability is declared twice',
      'parameter ability lists the value wisdom twice',
      'parameter weapon is declared, but no path uses it'
    ]);
  });

  it('reads the paths of every summed value and an attack target', () => {
    expect(
      termPathsOf({
        id: 'spell_save',
        kind: 'contest',
        actorModifier: { terms: [{ label: 'Marker', source: 'constant', value: 0 }] },
        actorPassive: {
          terms: [{ label: 'DC', source: 'derived_cache', scope: 'actor', path: '/dc' }]
        },
        opponentModifier: {
          terms: [{ label: 'Save', source: 'derived_cache', scope: 'opponent', path: '/s/{a}' }]
        },
        ties: 'opponent_wins'
      })
    ).toEqual(['/dc', '/s/{a}']);
    expect(
      termPathsOf({
        id: 'weapon_attack',
        kind: 'attack',
        modifier: {
          terms: [{ label: 'Hit', source: 'derived_cache', scope: 'actor', path: '/hit/{weapon}' }]
        },
        target: {
          label: 'AC',
          targetKind: 'armor_class',
          source: 'derived_cache',
          scope: 'opponent',
          path: '/ac'
        }
      })
    ).toEqual(['/hit/{weapon}', '/ac']);
  });
});

describe('allowedArguments', () => {
  it('names the values of an enum parameter, or the form of an id, with the description', () => {
    expect(allowedArguments(ability)).toBe('one of strength, wisdom');
    expect(
      allowedArguments({ name: 'weapon', kind: 'id', description: 'an equipped weapon' })
    ).toBe('an id of letters, digits, _ and - (an equipped weapon)');
  });
});

describe('the profiles document', () => {
  function parse(profile: Record<string, unknown>) {
    return checkProfilesDocumentSchema.safeParse({ profiles: [profile] });
  }

  it("reports each parameter issue with the profile's id", () => {
    const result = parse(saveWith(undefined, '/saves/{ability}/total'));

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.message)).toEqual([
      'Resolution profile saving_throw: path /saves/{ability}/total names {ability}, which is not a declared parameter'
    ]);
  });

  it('rejects a parameter name or a value that cannot be one path segment', () => {
    expect(parse(saveWith([{ ...ability, name: 'Ability' }], '/saves/{ability}')).success).toBe(
      false
    );
    expect(parse(saveWith([{ ...ability, values: ['wis/dom'] }], '/saves/{ability}')).success).toBe(
      false
    );
    expect(
      parse(saveWith([{ ...ability, values: ['constructor'] }], '/saves/{ability}')).success
    ).toBe(false);
    expect(parse(saveWith([{ ...ability, values: [] }], '/saves/{ability}')).success).toBe(false);
  });
});
