import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import YAML from 'yaml';
import { EventLogRepository } from '@storywarden/audit';
import { promiseTry } from '@storywarden/shared/util';
import { CampaignNotFoundError } from '../../domain/campaign-not-found.error';
import { InvalidPolicyChangeError } from '../../domain/invalid-policy-change.error';
import { withPolicyValue } from '../../domain/policy/policy-change';
import type { CampaignPolicy } from '../../domain/policy/policy.types';
import { CampaignPolicyFiles } from '../ports/campaign-policy-files.port';
import { CampaignRepository } from '../ports/campaign.repository';
import { PolicyVersionRepository } from '../ports/policy-version.repository';
import { DraftPolicyVersionCommand } from './draft-policy-version.command';
import { appendPolicyChange } from './append-policy-change';

function parsePolicyValue(rawValue: string): unknown {
  const parsed: unknown = YAML.parse(rawValue);

  if (parsed === undefined) {
    throw InvalidPolicyChangeError.emptyValue();
  }

  return parsed;
}

/**
 * Reads the active policy, sets the value, has the campaign draft its next version, writes that
 * version's file and lifecycle row, records `policy_change` and publishes
 * `PolicyVersionDraftedEvent`. The writes run without a common transaction, a known gap (tracked
 * as SW-104).
 */
@CommandHandler(DraftPolicyVersionCommand)
export class DraftPolicyVersionHandler implements ICommandHandler<DraftPolicyVersionCommand> {
  constructor(
    private readonly campaigns: CampaignRepository,
    private readonly policyVersions: PolicyVersionRepository,
    private readonly files: CampaignPolicyFiles,
    private readonly eventLog: EventLogRepository,
    private readonly publisher: EventPublisher
  ) {}

  execute({ session, path, rawValue }: DraftPolicyVersionCommand): Promise<CampaignPolicy> {
    return promiseTry(() => {
      const { campaignId } = session;
      const loaded = this.campaigns.load(campaignId);

      if (!loaded) {
        throw new CampaignNotFoundError(campaignId);
      }

      const campaign = this.publisher.mergeObjectContext(loaded);
      const activePolicy = this.files.read(campaignId, campaign.activePolicyVersion);
      const changedPolicy = withPolicyValue(activePolicy, path, parsePolicyValue(rawValue));
      const draft = {
        ...changedPolicy,
        version: campaign.draftPolicyVersion()
      } satisfies CampaignPolicy;

      this.files.write(campaignId, draft);
      this.policyVersions.upsert({ campaignId, version: draft.version, status: 'draft' });
      appendPolicyChange(this.eventLog, session, {
        changeKind: 'version_created',
        path,
        version: draft.version
      });
      campaign.commit();

      return draft;
    });
  }
}
