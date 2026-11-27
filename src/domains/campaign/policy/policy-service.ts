import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import YAML from 'yaml';
import type { CampaignRecord, CampaignRepository } from '../campaign-repository.js';
import type { EventLog } from '#domains/audit/index.js';
import type { PolicyVersionRepository } from './policy-version-repository.js';
import { diffPolicies, type PolicyDiffEntry } from './policy-diff.js';
import { loadCampaignPolicy } from './policy-loader.js';
import { campaignPolicySchema, type CampaignPolicy } from './types.js';

/** The campaign and session a `PolicyService` acts for, and the stores it reads and writes. */
export type PolicyServiceDeps = {
  campaignDir: string;
  campaignId: string;
  sessionId: string;
  campaigns: CampaignRepository;
  policyVersions: PolicyVersionRepository;
  eventLog: EventLog;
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

/**
 * One campaign's policy as files and lifecycle rows: shows the active version, diffs two
 * versions, writes a changed value as a new draft version and activates a version. Each change
 * records a `policy_change` event in the session's owner audit.
 */
export class PolicyService {
  constructor(private readonly deps: PolicyServiceDeps) {}

  showActivePolicy(): CampaignPolicy {
    return this.getActivePolicy();
  }

  diffVersions(fromVersion: number, toVersion: number): PolicyDiffEntry[] {
    return diffPolicies(
      loadPolicyVersion(this.deps.campaignDir, fromVersion),
      loadPolicyVersion(this.deps.campaignDir, toVersion)
    );
  }

  /** Writes the active policy with `pathExpression` set to `rawValue` (YAML) as a new draft. */
  setValue(pathExpression: string, rawValue: string): CampaignPolicy {
    const activePolicy = this.getActivePolicy();
    const nextVersion = this.getNextVersion();
    const nextPolicy = campaignPolicySchema.parse(
      updatePolicyPath(activePolicy, pathExpression, parsePolicyValue(rawValue))
    );

    const draftPolicy = {
      ...nextPolicy,
      version: nextVersion
    } satisfies CampaignPolicy;

    this.writePolicyFile(draftPolicy);
    this.deps.policyVersions.upsert({
      campaignId: this.deps.campaignId,
      version: nextVersion,
      status: 'draft'
    });
    this.deps.eventLog.append(
      this.deps.sessionId,
      'policy_change',
      {
        changeKind: 'version_created',
        path: pathExpression,
        version: nextVersion
      },
      'owner_audit'
    );

    return draftPolicy;
  }

  activateVersion(version: number): CampaignPolicy {
    const policy = loadPolicyVersion(this.deps.campaignDir, version);
    const activatedAt = new Date().toISOString();

    this.deps.policyVersions.activate({
      campaignId: this.deps.campaignId,
      version,
      activatedAt
    });
    this.deps.campaigns.setActivePolicy({
      id: this.deps.campaignId,
      activePolicyVersion: policy.version,
      locale: policy.engine.locale
    });
    this.deps.eventLog.append(
      this.deps.sessionId,
      'policy_change',
      {
        changeKind: 'version_activated',
        version: policy.version
      },
      'owner_audit'
    );

    return policy;
  }

  private getCampaign(): CampaignRecord {
    const campaign = this.deps.campaigns.get(this.deps.campaignId);

    if (!campaign) {
      throw new Error(`Missing campaign: ${this.deps.campaignId}`);
    }

    return campaign;
  }

  private getActivePolicy(): CampaignPolicy {
    const campaign = this.getCampaign();

    return loadPolicyVersion(this.deps.campaignDir, campaign.activePolicyVersion);
  }

  private getNextVersion(): number {
    const activeVersion = this.getCampaign().activePolicyVersion;
    const versions = this.deps.policyVersions
      .listByCampaign(this.deps.campaignId)
      .map((entry) => entry.version);

    return Math.max(activeVersion, ...versions) + 1;
  }

  private writePolicyFile(policy: CampaignPolicy): void {
    const policyDir = path.join(this.deps.campaignDir, 'policy');
    const policyFile = path.join(policyDir, `policy.v${policy.version}.yaml`);

    fs.mkdirSync(policyDir, { recursive: true });
    fs.writeFileSync(policyFile, YAML.stringify(policy), 'utf8');
  }
}

/** Migration wrapper for SW-65: tests still call it. Removed with the other `createX` wrappers. */
export function createPolicyService(deps: PolicyServiceDeps): PolicyService {
  return new PolicyService(deps);
}
