import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import type { z } from 'zod';
import { campaignPolicySchema } from '../domain/policy/policy.types';

/** Each issue as `field: message` (`engine.locale: must be …`), or its message for the file. */
function formatIssues(error: z.ZodError): string {
  return error.issues
    .map(({ path: issuePath, message }) =>
      issuePath.length > 0 ? `${issuePath.map(String).join('.')}: ${message}` : message
    )
    .join('; ');
}

/**
 * Reads the policy file of `version` in the campaign's folder. A file the policy schema refuses,
 * such as one whose locale is no single safe path segment, fails with the file and each field at
 * fault, and the schema's error as its cause; no other version or locale stands in for it.
 */
export function loadCampaignPolicy(input: { campaignDir: URL; version: number }) {
  const campaignDir = fileURLToPath(input.campaignDir);
  const filePath = path.join(campaignDir, 'policy', `policy.v${input.version}.yaml`);
  const raw: unknown = YAML.parse(fs.readFileSync(filePath, 'utf8'));
  const parsed = campaignPolicySchema.safeParse(raw);

  if (!parsed.success) {
    throw new Error(
      `Invalid policy file ${filePath}: ${formatIssues(parsed.error)}. Fix the file, then try ` +
        'again.',
      { cause: parsed.error }
    );
  }

  const policy = parsed.data;

  if (policy.version !== input.version) {
    throw new Error(
      `Policy version mismatch for ${filePath}: expected ${input.version}, got ${policy.version}`
    );
  }

  return policy;
}
