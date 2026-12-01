import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { loadCampaignPolicy } from './campaign-policy.loader';

/** The policy file of `version` in the fixture campaign's folder, as the loader names it. */
function fixturePolicyFile(campaign: string, version: number) {
  return path.join(
    fileURLToPath(new URL(`../testing/fixtures/${campaign}/`, import.meta.url)),
    'policy',
    `policy.v${String(version)}.yaml`
  );
}

describe('loadCampaignPolicy', () => {
  it('loads the richer versioned campaign policy shape', () => {
    const policy = loadCampaignPolicy({
      campaignDir: new URL('../testing/fixtures/campaign-alpha/', import.meta.url),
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

  it('rejects unknown top-level fields in the policy file, naming the file', () => {
    expect(() =>
      loadCampaignPolicy({
        campaignDir: new URL('../testing/fixtures/campaign-invalid/', import.meta.url),
        version: 2
      })
    ).toThrow(
      `Invalid policy file ${fixturePolicyFile('campaign-invalid', 2)}: Unrecognized key: ` +
        '"unexpected". Fix the file, then try again.'
    );
  });

  it('rejects a locale that is no single safe path segment, naming the file and the field', () => {
    expect(() =>
      loadCampaignPolicy({
        campaignDir: new URL('../testing/fixtures/campaign-bad-locale/', import.meta.url),
        version: 2
      })
    ).toThrow(
      expect.objectContaining({
        message:
          `Invalid policy file ${fixturePolicyFile('campaign-bad-locale', 2)}: engine.locale: ` +
          'must be a locale such as en or pt-BR, of at least 2 letters, digits, dots, ' +
          'underscores and hyphens, starting with a letter or a digit. Fix the file, then try ' +
          'again.',
        cause: expect.any(z.ZodError)
      })
    );
  });

  it('rejects a policy file when the YAML version does not match the requested version', () => {
    expect(() =>
      loadCampaignPolicy({
        campaignDir: new URL('../testing/fixtures/campaign-version-mismatch/', import.meta.url),
        version: 2
      })
    ).toThrow(/Policy version mismatch/i);
  });
});
