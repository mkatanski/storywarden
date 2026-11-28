import { randomUUID } from 'node:crypto';
import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { Campaign } from '../../domain/campaign';
import type { CampaignRecord } from '../../domain/campaign.types';
import { CampaignPolicyFiles } from '../ports/campaign-policy-files.port';
import { CampaignRepository } from '../ports/campaign.repository';
import { CreateCampaignCommand } from './create-campaign.command';

/**
 * Creates the campaign, writes its row (with the lifecycle row of its first policy version) and its
 * first policy file in one transaction, then publishes `CampaignCreatedEvent`. When the file cannot
 * be written, the row rolls back, so a retry creates the campaign once.
 */
@CommandHandler(CreateCampaignCommand)
export class CreateCampaignHandler implements ICommandHandler<CreateCampaignCommand> {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly campaigns: CampaignRepository,
    private readonly policyFiles: CampaignPolicyFiles,
    private readonly publisher: EventPublisher
  ) {}

  execute({ input }: CreateCampaignCommand): Promise<CampaignRecord> {
    return promiseTry(() => {
      const campaign = this.transactions.run(() => {
        const created = this.publisher.mergeObjectContext(
          Campaign.create({ id: randomUUID(), ...input })
        );

        this.campaigns.create(created.toRecord());
        this.policyFiles.ensureDefault(created.id, {
          locale: created.locale,
          version: created.activePolicyVersion
        });

        return created;
      });

      campaign.commit();

      return campaign.toRecord();
    });
  }
}
