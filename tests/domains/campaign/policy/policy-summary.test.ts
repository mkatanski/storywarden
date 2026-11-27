import { describe, expect, it } from 'vitest';
import {
  buildGmEnginePolicy,
  buildGmPolicySummary
} from '#domains/campaign/policy/policy-summary.js';
import type { CampaignPolicy } from '#domains/campaign/policy/types.js';

const policy: CampaignPolicy = {
  schemaVersion: 1,
  version: 3,
  engine: {
    locale: 'pl',
    showDcs: false,
    allowHiddenRolls: true
  },
  judgment: {
    rollDisposition: 'standard',
    failForward: 'soft',
    informationGenerosity: 'medium',
    retreatSafetyValve: 'soft',
    rewardCadence: 'standard'
  },
  tone: {
    narrationDensity: 'rich',
    npcWarmth: 'warm',
    kidSafetyLevel: 'cautious'
  }
};

describe('policy runtime surfaces', () => {
  it('builds an explicit engine policy surface from engine-owned fields', () => {
    expect(buildGmEnginePolicy(policy)).toEqual({
      locale: 'pl',
      showDcs: false,
      allowHiddenRolls: true
    });
  });

  it('keeps prompt-guided policy summary separate from engine-owned fields', () => {
    expect(buildGmPolicySummary(policy)).toEqual({
      version: 3,
      rollDisposition: 'standard',
      failForward: 'soft',
      informationGenerosity: 'medium',
      retreatSafetyValve: 'soft',
      rewardCadence: 'standard',
      narrationDensity: 'rich',
      npcWarmth: 'warm',
      kidSafetyLevel: 'cautious'
    });
  });
});
