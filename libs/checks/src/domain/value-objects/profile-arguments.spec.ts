import { describe, expect, it } from 'vitest';
import type { CheckProfile } from '../check.types';
import { ProfileArguments } from './profile-arguments';

const savingThrow: CheckProfile = {
  id: 'saving_throw',
  kind: 'save',
  parameters: [{ name: 'ability', kind: 'enum', values: ['strength', 'wisdom'] }],
  modifier: {
    terms: [
      {
        label: 'Save total',
        source: 'derived_cache',
        scope: 'actor',
        path: '/saves/{ability}/total'
      }
    ]
  }
};

const weaponAttack: CheckProfile = {
  id: 'weapon_attack',
  kind: 'attack',
  parameters: [{ name: 'weapon', kind: 'id', description: 'the weapon item id' }],
  modifier: {
    terms: [
      {
        label: 'Hit bonus',
        source: 'derived_cache',
        scope: 'actor',
        path: '/attacks/{weapon}/hitBonus'
      }
    ]
  },
  target: {
    label: 'Armor Class',
    targetKind: 'armor_class',
    source: 'derived_cache',
    scope: 'opponent',
    path: '/defense/armorClass'
  }
};

const plainCheck: CheckProfile = {
  id: 'plain_check',
  kind: 'check',
  modifier: { terms: [{ label: 'Flat', source: 'constant', value: 1 }] }
};

describe('ProfileArguments', () => {
  it("fills a profile's placeholders with the request's arguments and records them", () => {
    const args = ProfileArguments.of(savingThrow, { ability: 'wisdom' });

    expect(args.fill('/saves/{ability}/total')).toBe('/saves/wisdom/total');
    expect(args.toData()).toEqual({ ability: 'wisdom' });
  });

  it('takes any id for an id parameter', () => {
    const args = ProfileArguments.of(weaponAttack, { weapon: 'f3a1-greatsword_2' });

    expect(args.fill('/attacks/{weapon}/hitBonus')).toBe('/attacks/f3a1-greatsword_2/hitBonus');
  });

  it('takes no arguments for a profile without parameters, and records none', () => {
    expect(ProfileArguments.of(plainCheck, undefined).toData()).toBeUndefined();
    expect(ProfileArguments.of(plainCheck, {}).toData()).toBeUndefined();
  });

  it('refuses a missing argument, naming the values the parameter takes', () => {
    expect(() => ProfileArguments.of(savingThrow, undefined)).toThrow(
      'Resolution profile saving_throw needs profileArguments.ability: one of strength, wisdom'
    );
    expect(() => ProfileArguments.of(weaponAttack, {})).toThrow(
      'Resolution profile weapon_attack needs profileArguments.weapon: an id of letters, digits, _ and - (the weapon item id)'
    );
  });

  it('refuses an argument the profile has no parameter for, naming the ones it takes', () => {
    expect(() => ProfileArguments.of(savingThrow, { ability: 'wisdom', skill: 'stealth' })).toThrow(
      'Resolution profile saving_throw has no parameter "skill"; it takes profileArguments ability'
    );
    expect(() => ProfileArguments.of(plainCheck, { ability: 'wisdom' })).toThrow(
      'Resolution profile plain_check has no parameter "ability"; it takes no profileArguments'
    );
  });

  it('refuses a value the parameter does not take', () => {
    expect(() => ProfileArguments.of(savingThrow, { ability: 'Wisdom' })).toThrow(
      'Resolution profile saving_throw cannot take "Wisdom" for profileArguments.ability: one of strength, wisdom'
    );
    expect(() => ProfileArguments.of(weaponAttack, { weapon: 'sword/../hp' })).toThrow(
      'Resolution profile weapon_attack cannot take "sword/../hp" for profileArguments.weapon'
    );
    expect(() => ProfileArguments.of(weaponAttack, { weapon: 'constructor' })).toThrow(
      /cannot take "constructor"/
    );
  });

  it('does not read an argument from the prototype of the arguments object', () => {
    const inherited = Object.create({ ability: 'wisdom' }) as Record<string, string>;

    expect(() => ProfileArguments.of(savingThrow, inherited)).toThrow(
      'Resolution profile saving_throw needs profileArguments.ability'
    );
  });
});
