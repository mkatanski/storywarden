import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { Campaign } from '../../domain/campaign';
import type { CampaignRecord } from '../../domain/campaign.types';
import { CampaignPolicyFiles } from '../ports/campaign-policy-files.port';
import { CampaignRepository } from '../ports/campaign.repository';
import { EnsureCampaignCommand } from './ensure-campaign.command';

/**
 * Adds the campaign unless its id exists, and returns it as stored. Only a campaign this command
 * created gets the default policy file and publishes `CampaignCreatedEvent`: an existing campaign
 * whose pinned policy file is missing stays an error for whoever reads its policy. The row and the
 * file are written in one transaction, the file last, so a file that cannot be written rolls the
 * new campaign back.
 */
@CommandHandler(EnsureCampaignCommand)
export class EnsureCampaignHandler implements ICommandHandler<EnsureCampaignCommand> {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly campaigns: CampaignRepository,
    private readonly policyFiles: CampaignPolicyFiles,
    private readonly publisher: EventPublisher
  ) {}

  execute({ input }: EnsureCampaignCommand): Promise<CampaignRecord> {
    return promiseTry(() => {
      const { campaign, created } = this.transactions.run(() => {
        const isNew = this.campaigns.get(input.id) === null;
        const candidate = this.publisher.mergeObjectContext(Campaign.create(input));

        // The insert skips a taken id, so an existing campaign keeps its row and its pin; the seed
        // of its active policy version runs again either way.
        this.campaigns.ensure(candidate.toRecord());

        const stored = this.campaigns.get(input.id);

        if (!stored) {
          throw new Error(`Missing campaign after initialization: ${input.id}`);
        }

        if (isNew) {
          this.policyFiles.ensureDefault(stored.id, {
            locale: stored.locale,
            version: stored.activePolicyVersion
          });
        }

        return { campaign: stored, created: isNew ? candidate : null };
      });

      created?.commit();

      return campaign;
    });
  }
}
