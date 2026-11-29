import { describe, expect, it } from 'vitest';
import { withPolicyValue } from './policy-change';
import type { CampaignPolicy } from './policy.types';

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

  it.each(['__proto__.toString', 'constructor.prototype.toString', 'judgment.__proto__.x'])(
    'refuses %s, a path out of the policy into a prototype, and changes no prototype',
    (path) => {
      const toString = Object.getOwnPropertyDescriptor(Object.prototype, 'toString');

      expect(() => withPolicyValue(policy, path, 'polluted')).toThrow(
        `Invalid policy path: ${path}`
      );
      expect(Object.getOwnPropertyDescriptor(Object.prototype, 'toString')).toEqual(toString);
      expect(Object.hasOwn(Object.prototype, 'x')).toBe(false);
      expect(Object.getPrototypeOf(policy.judgment)).toBe(Object.prototype);
    }
  );

  it('refuses a value the policy schema does not allow', () => {
    expect(() => withPolicyValue(policy, 'engine.showDcs', 'sometimes')).toThrow(/showDcs/);
  });
});
