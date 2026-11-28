import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { campaignPolicySchema } from '../domain/policy/policy.types';

export function loadCampaignPolicy(input: { campaignDir: URL; version: number }) {
  const campaignDir = fileURLToPath(input.campaignDir);
  const filePath = path.join(campaignDir, 'policy', `policy.v${input.version}.yaml`);
  const raw: unknown = YAML.parse(fs.readFileSync(filePath, 'utf8'));
  const policy = campaignPolicySchema.parse(raw);

  if (policy.version !== input.version) {
    throw new Error(
      `Policy version mismatch for ${filePath}: expected ${input.version}, got ${policy.version}`
    );
  }

  return policy;
}
