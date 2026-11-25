import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import YAML from 'yaml';
import type { createCampaignRepository } from '../db/repositories/campaign-repository.js';
import type { createEventLog } from '../memory/event-log.js';
import type { createPolicyVersionRepository } from '../db/repositories/policy-version-repository.js';
import { diffPolicies } from './policy-diff.js';
import { loadCampaignPolicy } from './policy-loader.js';
import { campaignPolicySchema, type CampaignPolicy } from './types.js';

type PolicyServiceInput = {
  campaignDir: string;
  campaignId: string;
  sessionId: string;
  campaigns: ReturnType<typeof createCampaignRepository>;
  policyVersions: ReturnType<typeof createPolicyVersionRepository>;
  eventLog: ReturnType<typeof createEventLog>;
};

function loadPolicyVersion(campaignDir: string, version: number) {
  return loadCampaignPolicy({
    campaignDir: pathToFileURL(campaignDir),
    version
  });
}

function parsePolicyValue(rawValue: string) {
  const parsed: unknown = YAML.parse(rawValue);

  if (parsed === undefined) {
    throw new Error('Policy value cannot be empty');
  }

  return parsed;
}

function updatePolicyPath(policy: CampaignPolicy, pathExpression: string, value: unknown) {
  const segments = pathExpression.split('.').filter(Boolean);

  if (segments.length === 0) {
    throw new Error('Policy path cannot be empty');
  }

  if (segments[0] === 'schemaVersion' || segments[0] === 'version') {
    throw new Error(`Policy path is read-only: ${pathExpression}`);
  }

  const nextPolicy = structuredClone(policy) as Record<string, unknown>;
  let current: Record<string, unknown> = nextPolicy;

  for (const segment of segments.slice(0, -1)) {
    const child = current[segment];

    if (child === null || typeof child !== 'object' || Array.isArray(child)) {
      throw new Error(`Invalid policy path: ${pathExpression}`);
    }

    current = child as Record<string, unknown>;
  }

  const leaf = segments.at(-1);

  if (!leaf) {
    throw new Error('Policy path cannot be empty');
  }

  if (!(leaf in current)) {
    throw new Error(`Invalid policy path: ${pathExpression}`);
  }

  current[leaf] = value;

  return campaignPolicySchema.parse(nextPolicy);
}

export function createPolicyService(input: PolicyServiceInput) {
  function getCampaign() {
    const campaign = input.campaigns.get(input.campaignId);

    if (!campaign) {
      throw new Error(`Missing campaign: ${input.campaignId}`);
    }

    return campaign;
  }

  function getActivePolicy() {
    const campaign = getCampaign();

    return loadPolicyVersion(input.campaignDir, campaign.activePolicyVersion);
  }

  function getNextVersion() {
    const activeVersion = getCampaign().activePolicyVersion;
    const versions = (
      input.policyVersions.listByCampaign(input.campaignId) as Array<{ version: number }>
    ).map((entry) => entry.version);

    return Math.max(activeVersion, ...versions) + 1;
  }

  function writePolicyFile(policy: CampaignPolicy) {
    const policyDir = path.join(input.campaignDir, 'policy');
    const policyFile = path.join(policyDir, `policy.v${policy.version}.yaml`);

    fs.mkdirSync(policyDir, { recursive: true });
    fs.writeFileSync(policyFile, YAML.stringify(policy), 'utf8');
  }

  return {
    showActivePolicy() {
      return getActivePolicy();
    },
    diffVersions(fromVersion: number, toVersion: number) {
      return diffPolicies(
        loadPolicyVersion(input.campaignDir, fromVersion),
        loadPolicyVersion(input.campaignDir, toVersion)
      );
    },
    setValue(pathExpression: string, rawValue: string) {
      const activePolicy = getActivePolicy();
      const nextVersion = getNextVersion();
      const nextPolicy = campaignPolicySchema.parse(
        updatePolicyPath(activePolicy, pathExpression, parsePolicyValue(rawValue))
      );

      const draftPolicy = {
        ...nextPolicy,
        version: nextVersion
      } satisfies CampaignPolicy;

      writePolicyFile(draftPolicy);
      input.policyVersions.upsert({
        campaignId: input.campaignId,
        version: nextVersion,
        status: 'draft'
      });
      input.eventLog.append(
        input.sessionId,
        'policy_change',
        {
          changeKind: 'version_created',
          path: pathExpression,
          version: nextVersion
        },
        'owner_audit'
      );

      return draftPolicy;
    },
    activateVersion(version: number) {
      const policy = loadPolicyVersion(input.campaignDir, version);
      const activatedAt = new Date().toISOString();

      input.policyVersions.activate({
        campaignId: input.campaignId,
        version,
        activatedAt
      });
      input.campaigns.setActivePolicy({
        id: input.campaignId,
        activePolicyVersion: policy.version,
        locale: policy.engine.locale
      });
      input.eventLog.append(
        input.sessionId,
        'policy_change',
        {
          changeKind: 'version_activated',
          version: policy.version
        },
        'owner_audit'
      );

      return policy;
    }
  };
}
