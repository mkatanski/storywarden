import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { PolicyVersionNotFoundError } from '../../domain/policy-version-not-found.error';
import { enforcePolicyChangeGuard } from '../../domain/policy/policy-change-guard';
import type { CampaignPolicy } from '../../domain/policy/policy.types';
import { CampaignPolicyFiles } from '../ports/campaign-policy-files.port';
import { CampaignRepository } from '../ports/campaign.repository';
import { PolicyVersionRepository } from '../ports/policy-version.repository';
import { ActivatePolicyVersionCommand } from './activate-policy-version.command';
import { appendPolicyChange } from './append-policy-change';

/**
 * Reads the version's policy file first, so a missing or invalid file refuses the activation; then
 * checks it against the command's guard, which reads the active version's file only when the guard
 * compares with it; then has the campaign activate the version with the file's locale, and writes
 * the lifecycle rows, the campaign row and the `policy_change` entry in one transaction; then
 * publishes `PolicyActivatedEvent`.
 */
@CommandHandler(ActivatePolicyVersionCommand)
export class ActivatePolicyVersionHandler implements ICommandHandler<ActivatePolicyVersionCommand> {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly campaigns: CampaignRepository,
    private readonly policyVersions: PolicyVersionRepository,
    private readonly files: CampaignPolicyFiles,
    private readonly eventLog: EventLogRepository,
    private readonly publisher: EventPublisher
  ) {}

  execute({ session, version, guard }: ActivatePolicyVersionCommand): Promise<CampaignPolicy> {
    return promiseTry(() => {
      const { campaignId } = session;
      const policy = this.files.read(campaignId, version);
      const campaign = this.transactions.run(() => {
        const loaded = this.campaigns.load(campaignId);

        // Without the campaign, it has no version to activate either.
        if (!loaded) {
          throw new PolicyVersionNotFoundError(campaignId, version);
        }

        const activating = this.publisher.mergeObjectContext(loaded);

        enforcePolicyChangeGuard(guard, policy, () =>
          this.files.read(campaignId, activating.activePolicyVersion)
        );
        activating.activatePolicyVersion(policy.version, policy.engine.locale);
        this.policyVersions.activate({
          campaignId,
          version: policy.version,
          activatedAt: new Date().toISOString()
        });
        this.campaigns.setActivePolicy({
          id: campaignId,
          activePolicyVersion: policy.version,
          locale: policy.engine.locale
        });
        appendPolicyChange(this.eventLog, session, {
          changeKind: 'version_activated',
          version: policy.version
        });

        return activating;
      });

      campaign.commit();

      return policy;
    });
  }
}
