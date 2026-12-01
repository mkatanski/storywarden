import { describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { InvalidPolicyChangeError } from '../invalid-policy-change.error';
import { SETTABLE_POLICY_PATHS, acceptedPolicyValues, withPolicyValue } from './policy-change';
import type { CampaignPolicy } from './policy.types';

/** What a locale may hold, as the shared locale rule describes it. */
const LOCALE_RULE =
  'a locale such as en or pt-BR, of at least 2 letters, digits, dots, underscores and hyphens, ' +
  'starting with a letter or a digit';

const policy: CampaignPolicy = {
  schemaVersion: 1,
  version: 1,
  engine: { locale: 'en', showDcs: false, allowHiddenRolls: true },
  judgment: {
    rollDisposition: 'standard',
    failForward: 'off',
    informationGenerosity: 'medium',
    retreatSafetyValve: 'off',
    rewardCadence: 'standard'
  },
  tone: { narrationDensity: 'balanced', npcWarmth: 'neutral', kidSafetyLevel: 'standard' }
};

describe('withPolicyValue', () => {
  it('sets the field at the path and leaves the policy it was given alone', () => {
    expect(withPolicyValue(policy, 'judgment.failForward', 'strong').judgment.failForward).toBe(
      'strong'
    );
    expect(policy.judgment.failForward).toBe('off');
  });

  it('refuses an empty path, the versions, and a path the policy does not have', () => {
    expect(() => withPolicyValue(policy, '', 'x')).toThrow('Policy path cannot be empty');
    expect(() => withPolicyValue(policy, 'schemaVersion', 2)).toThrow(
      'Policy path is read-only: schemaVersion'
    );
    expect(() => withPolicyValue(policy, 'engine.locale.code', 'pl')).toThrow(
      'Invalid policy path: engine.locale.code'
    );
    expect(() => withPolicyValue(policy, 'engine.volume', 3)).toThrow(
      'Invalid policy path: engine.volume'
    );
  });

  it.each([
    '__proto__',
    'constructor',
    'tone.__proto__',
    '__proto__.toString',
    'constructor.prototype.toString',
    'judgment.__proto__.x'
  ])('refuses %s, a path out of the policy into a prototype, and changes no prototype', (path) => {
    const toString = Object.getOwnPropertyDescriptor(Object.prototype, 'toString');

    expect(() => withPolicyValue(policy, path, 'polluted')).toThrow(`Invalid policy path: ${path}`);
    expect(Object.getOwnPropertyDescriptor(Object.prototype, 'toString')).toEqual(toString);
    expect(Object.hasOwn(Object.prototype, 'x')).toBe(false);
    expect(Object.getPrototypeOf(policy.judgment)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(policy.tone)).toBe(Object.prototype);
  });

  it('names the path it refuses, for the caller to offer the settable ones', () => {
    const refused = (path: string) => {
      try {
        withPolicyValue(policy, path, 'x');
      } catch (error) {
        return error instanceof InvalidPolicyChangeError ? error.path : 'not a policy change error';
      }

      return 'not refused';
    };

    expect(refused('engine.volume')).toBe('engine.volume');
    expect(refused('version')).toBe('version');
    expect(refused('')).toBe('');
  });

  it('lists every field of every section as a settable path, and each one sets', () => {
    expect(SETTABLE_POLICY_PATHS).toEqual([
      'engine.locale',
      'engine.showDcs',
      'engine.allowHiddenRolls',
      'judgment.rollDisposition',
      'judgment.failForward',
      'judgment.informationGenerosity',
      'judgment.retreatSafetyValve',
      'judgment.rewardCadence',
      'tone.narrationDensity',
      'tone.npcWarmth',
      'tone.kidSafetyLevel'
    ]);

    // Setting each field to the value it has is a valid change, so each path names a real field.
    const sections = new Map<string, Record<string, unknown>>([
      ['engine', policy.engine],
      ['judgment', policy.judgment],
      ['tone', policy.tone]
    ]);

    for (const path of SETTABLE_POLICY_PATHS) {
      const [section = '', field = ''] = path.split('.');

      expect(
        () => withPolicyValue(policy, path, sections.get(section)?.[field]),
        path
      ).not.toThrow();
    }
  });

  it('sets a whole section', () => {
    const tone = { narrationDensity: 'rich', npcWarmth: 'warm', kidSafetyLevel: 'strict' };

    expect(withPolicyValue(policy, 'tone', tone).tone).toEqual(tone);
    expect(policy.tone.npcWarmth).toBe('neutral');
  });

  it('refuses a value the policy schema does not allow, naming the values the path takes', () => {
    expect(() => withPolicyValue(policy, 'engine.showDcs', 'sometimes')).toThrow(
      expect.objectContaining({
        name: 'InvalidPolicyChangeError',
        message: 'Invalid policy value for engine.showDcs; value is true or false',
        path: null,
        cause: expect.any(z.ZodError)
      })
    );
    expect(() => withPolicyValue(policy, 'tone.npcWarmth', 'scorching')).toThrow(
      'Invalid policy value for tone.npcWarmth; value is one of: cold, neutral, warm'
    );
    expect(() => withPolicyValue(policy, 'tone', { npcWarmth: 'warm' })).toThrow(
      'Invalid policy value for tone; value is an object with narrationDensity (one of: terse, ' +
        'balanced, rich), npcWarmth (one of: cold, neutral, warm), kidSafetyLevel (one of: ' +
        'standard, cautious, strict)'
    );
  });

  it('sets a locale that is a single safe path segment, listed by the module or not', () => {
    expect(withPolicyValue(policy, 'engine.locale', 'pt-BR').engine.locale).toBe('pt-BR');
    expect(withPolicyValue(policy, 'engine.locale', 'x-pirate').engine.locale).toBe('x-pirate');
  });

  it.each(['../x', '..', 'en/x', '/en', '.en', 'e', 'en US'])(
    'refuses the locale %j, saying what a locale may hold',
    (locale) => {
      expect(() => withPolicyValue(policy, 'engine.locale', locale)).toThrow(
        expect.objectContaining({
          name: 'InvalidPolicyChangeError',
          message: `Invalid policy value for engine.locale; value is ${LOCALE_RULE}`,
          path: null,
          cause: expect.any(z.ZodError)
        })
      );
      // The locale is refused whether the change sets the field or its whole section.
      expect(() => withPolicyValue(policy, 'engine', { ...policy.engine, locale })).toThrow(
        'Invalid policy value for engine; value is an object with locale ('
      );
    }
  );
});

describe('acceptedPolicyValues', () => {
  it('names the values a field or a section takes, read from the policy schema', () => {
    expect(acceptedPolicyValues('judgment.failForward')).toBe('one of: off, soft, strong');
    expect(acceptedPolicyValues('engine.allowHiddenRolls')).toBe('true or false');
    expect(acceptedPolicyValues('engine.locale')).toBe(LOCALE_RULE);
    expect(acceptedPolicyValues('engine')).toBe(
      `an object with locale (${LOCALE_RULE}), showDcs (true or false), ` +
        'allowHiddenRolls (true or false)'
    );
  });

  it('refuses a path no change may set, as withPolicyValue does', () => {
    expect(() => acceptedPolicyValues('')).toThrow('Policy path cannot be empty');
    expect(() => acceptedPolicyValues('version')).toThrow('Policy path is read-only: version');
    expect(() => acceptedPolicyValues('tone.loudness')).toThrow(
      'Invalid policy path: tone.loudness'
    );
    expect(() => acceptedPolicyValues('__proto__')).toThrow('Invalid policy path: __proto__');
  });
});

describe('InvalidPolicyChangeError.notYaml', () => {
  it('names the path and the values it takes, refuses the value, and keeps the parser error', () => {
    const parserError = new Error('Flow map must end with a }');
    const error = InvalidPolicyChangeError.notYaml(
      'tone.npcWarmth',
      acceptedPolicyValues('tone.npcWarmth'),
      parserError
    );

    expect(error.message).toBe(
      'Invalid policy value for tone.npcWarmth: not valid YAML; value is one of: cold, neutral, warm'
    );
    expect(error.path).toBeNull();
    expect(error.cause).toBe(parserError);
  });
});
