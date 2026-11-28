import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertSafePathSegment } from '@storywarden/core/filesystem';
import { buildDefaultCampaignPolicyFileContents } from '../domain/policy/default-policy';

export function toDirectoryUrl(dir: string) {
  const url = pathToFileURL(dir);
  return url.href.endsWith('/') ? url : new URL(`${url.href}/`);
}

export function buildCampaignDir(dataDir: string, campaignId: string) {
  return path.join(dataDir, 'campaigns', assertSafePathSegment(campaignId, 'campaignId'));
}

export function ensureCampaignPolicyFile(input: {
  campaignDir: string;
  locale: string;
  version: number;
}) {
  const policyDir = path.join(input.campaignDir, 'policy');
  const policyFile = path.join(policyDir, `policy.v${input.version}.yaml`);

  if (fs.existsSync(policyFile)) {
    return policyFile;
  }

  fs.mkdirSync(policyDir, { recursive: true });
  fs.writeFileSync(
    policyFile,
    buildDefaultCampaignPolicyFileContents({
      locale: input.locale,
      version: input.version
    }),
    'utf8'
  );

  return policyFile;
}
