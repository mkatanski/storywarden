import { describe, expect, it, vi } from 'vitest';
import { enforcePolicyChangeGuard } from './policy-change-guard';
import type { CampaignPolicy, KidSafetyLevel } from './policy.types';

function policyAt(kidSafetyLevel: KidSafetyLevel): CampaignPolicy {
  return {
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
    tone: { narrationDensity: 'balanced', npcWarmth: 'neutral', kidSafetyLevel }
  };
}

const LOWER_OWNER_MESSAGE =
  "only the campaign's owner can do, in the terminal app (/policy) or in the campaign's policy file";

describe('enforcePolicyChangeGuard', () => {
  it.each<[KidSafetyLevel, KidSafetyLevel]>([
    ['strict', 'cautious'],
    ['strict', 'standard'],
    ['cautious', 'standard']
  ])(
    'refuses, under the kid safety floor, a change from %s down to %s, naming where the owner lowers it',
    (active, next) => {
      expect(() => {
        enforcePolicyChangeGuard('kidSafetyFloor', policyAt(next), () => policyAt(active));
      }).toThrow(
        `This change would lower the campaign's kid safety level from ${active} to ${next}, ` +
          `which ${LOWER_OWNER_MESSAGE}.`
      );
    }
  );

  it.each<[KidSafetyLevel, KidSafetyLevel]>([
    ['standard', 'standard'],
    ['cautious', 'cautious'],
    ['strict', 'strict'],
    ['standard', 'cautious'],
    ['standard', 'strict'],
    ['cautious', 'strict']
  ])('lets a change under the kid safety floor keep or raise it, from %s to %s', (active, next) => {
    expect(() => {
      enforcePolicyChangeGuard('kidSafetyFloor', policyAt(next), () => policyAt(active));
    }).not.toThrow();
  });

  it('lets a change without a guard lower the level, and reads no active policy for it', () => {
    const readActive = vi.fn(() => policyAt('strict'));

    expect(() => {
      enforcePolicyChangeGuard('none', policyAt('standard'), readActive);
    }).not.toThrow();
    expect(readActive).not.toHaveBeenCalled();
  });
});
