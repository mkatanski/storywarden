import { describe, expect, it } from 'vitest';
import { loadCampaignPolicy } from '../../src/policy/policy-loader.js';

describe('loadCampaignPolicy', () => {
  it('loads a versioned policy file with engine and prompt settings', () => {
    const policy = loadCampaignPolicy({
      campaignDir: new URL('../fixtures/campaign-alpha/', import.meta.url),
      version: 2
    });

    expect(policy.version).toBe(2);
    expect(policy.engine.showDcs).toBe(false);
    expect(policy.engine.allowHiddenRolls).toBe(true);
    expect(policy.prompt.failForward).toBe('soft');
    expect(policy.prompt.dmStyle).toBe('grim_focus');
  });

  it('rejects a policy file with an unexpected shape', () => {
    expect(() =>
      loadCampaignPolicy({
        campaignDir: new URL('../fixtures/campaign-invalid/', import.meta.url),
        version: 2
      })
    ).toThrowError(/invalid_type|allowHiddenRolls|Zod/i);
  });

  it('rejects a policy file when the YAML version does not match the requested version', () => {
    expect(() =>
      loadCampaignPolicy({
        campaignDir: new URL('../fixtures/campaign-version-mismatch/', import.meta.url),
        version: 2
      })
    ).toThrowError(/Policy version mismatch/i);
  });
});
