import { Injectable } from '@nestjs/common';
import YAML from 'yaml';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import { EventLogRepository } from '@storywarden/audit';
import type { CampaignRecord } from '../domain/campaign.types';
import { diffPolicies, type PolicyDiffEntry } from '../domain/policy/policy-diff';
import { campaignPolicySchema, type CampaignPolicy } from '../domain/policy/policy.types';
import { CampaignPolicyFiles } from './ports/campaign-policy-files.port';
import { CampaignRepository } from './ports/campaign.repository';
import { PolicyVersionRepository } from './ports/policy-version.repository';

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
 * Each campaign's policy as files and lifecycle rows: shows the active version, diffs two
 * versions, writes a changed value as a new draft version and activates a version. Each change
 * records a `policy_change` event in the owner audit of the session that made it.
 */
@Injectable()
export class PolicyService {
  constructor(
    private readonly campaigns: CampaignRepository,
    private readonly policyVersions: PolicyVersionRepository,
    private readonly eventLog: EventLogRepository,
    private readonly files: CampaignPolicyFiles
  ) {}

  showActivePolicy(campaign: CampaignContext): CampaignPolicy {
    return this.getActivePolicy(campaign.campaignId);
  }

  diffVersions(
    campaign: CampaignContext,
    fromVersion: number,
    toVersion: number
  ): PolicyDiffEntry[] {
    return diffPolicies(
      this.files.read(campaign.campaignId, fromVersion),
      this.files.read(campaign.campaignId, toVersion)
    );
  }

  /** Writes the active policy with `pathExpression` set to `rawValue` (YAML) as a new draft. */
  setValue(session: SessionContext, pathExpression: string, rawValue: string): CampaignPolicy {
    const { campaignId } = session;
    const activePolicy = this.getActivePolicy(campaignId);
    const nextVersion = this.getNextVersion(campaignId);
    const nextPolicy = campaignPolicySchema.parse(
      updatePolicyPath(activePolicy, pathExpression, parsePolicyValue(rawValue))
    );

    const draftPolicy = {
      ...nextPolicy,
      version: nextVersion
    } satisfies CampaignPolicy;

    this.files.write(campaignId, draftPolicy);
    this.policyVersions.upsert({
      campaignId,
      version: nextVersion,
      status: 'draft'
    });
    this.eventLog.append(
      session.sessionId,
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

  activateVersion(session: SessionContext, version: number): CampaignPolicy {
    const { campaignId } = session;
    const policy = this.files.read(campaignId, version);
    const activatedAt = new Date().toISOString();

    this.policyVersions.activate({
      campaignId,
      version,
      activatedAt
    });
    this.campaigns.setActivePolicy({
      id: campaignId,
      activePolicyVersion: policy.version,
      locale: policy.engine.locale
    });
    this.eventLog.append(
      session.sessionId,
      'policy_change',
      {
        changeKind: 'version_activated',
        version: policy.version
      },
      'owner_audit'
    );

    return policy;
  }

  private getCampaign(campaignId: string): CampaignRecord {
    const campaign = this.campaigns.get(campaignId);

    if (!campaign) {
      throw new Error(`Missing campaign: ${campaignId}`);
    }

    return campaign;
  }

  private getActivePolicy(campaignId: string): CampaignPolicy {
    return this.files.read(campaignId, this.getCampaign(campaignId).activePolicyVersion);
  }

  private getNextVersion(campaignId: string): number {
    const activeVersion = this.getCampaign(campaignId).activePolicyVersion;
    const versions = this.policyVersions.listByCampaign(campaignId).map((entry) => entry.version);

    return Math.max(activeVersion, ...versions) + 1;
  }
}
