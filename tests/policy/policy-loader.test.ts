import { describe, expect, it } from 'vitest';
import { loadCampaignPolicy } from '../../src/policy/policy-loader.js';

describe('loadCampaignPolicy', () => {
  it('loads the richer versioned campaign policy shape', () => {
    const policy = loadCampaignPolicy({
      campaignDir: new URL('../fixtures/campaign-alpha/', import.meta.url),
      version: 2
    });

    expect(policy.schemaVersion).toBe(1);
    expect(policy.version).toBe(2);
    expect(policy.engine).toEqual({
      locale: 'pl',
      showDcs: false,
      allowHiddenRolls: true
    });
    expect(policy.judgment).toEqual({
      rollDisposition: 'standard',
      failForward: 'soft',
      informationGenerosity: 'medium',
      retreatSafetyValve: 'soft',
      rewardCadence: 'standard'
    });
    expect(policy.tone).toEqual({
      narrationDensity: 'rich',
      npcWarmth: 'warm',
      kidSafetyLevel: 'cautious'
    });
  });

  it('rejects unknown top-level fields in the policy file', () => {
    expect(() =>
      loadCampaignPolicy({
        campaignDir: new URL('../fixtures/campaign-invalid/', import.meta.url),
        version: 2
      })
    ).toThrowError(/unrecognized_keys|unexpected|Zod/i);
  });

  it('rejects a policy file when the YAML version does not match the requested version', () => {
    expect(() =>
      loadCampaignPolicy({
        campaignDir: new URL('../fixtures/campaign-version-mismatch/', import.meta.url),
        version: 2
      })
    ).toThrowError(/Policy version mismatch/i);
  });

  it('normalizes a legacy engine-plus-prompt policy file into the current schema', () => {
    const policy = loadCampaignPolicy({
      campaignDir: new URL('../fixtures/campaign-legacy/', import.meta.url),
      version: 2
    });

    expect(policy).toEqual({
      schemaVersion: 1,
      version: 2,
      engine: {
        locale: 'pl',
        showDcs: false,
        allowHiddenRolls: true
      },
      judgment: {
        rollDisposition: 'standard',
        failForward: 'soft',
        informationGenerosity: 'medium',
        retreatSafetyValve: 'off',
        rewardCadence: 'standard'
      },
      tone: {
        narrationDensity: 'balanced',
        npcWarmth: 'neutral',
        kidSafetyLevel: 'standard'
      }
    });
  });
});
