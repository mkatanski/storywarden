import { CommandBus, CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { CreateCampaignCommand, type CampaignRecord } from '@storywarden/campaigns';
import { ListInstalledSystemsQuery } from '@storywarden/game-systems';
import type { EmptyCampaignName, SystemNotInstalled, UseCaseResult } from '../api/results.types';
import { findInstalledSystem } from '../storywarden/systems';
import { SetUpCampaignCommand } from './set-up-campaign.command';

/**
 * Checks that the system module is installed, which loads it before anything is written, and that
 * the trimmed name is not blank, then creates the campaign (campaigns' `CreateCampaignCommand`),
 * whose row rolls back when its policy file cannot be written. Nothing is created when a check
 * fails, so a retry creates the campaign once.
 */
@CommandHandler(SetUpCampaignCommand)
export class SetUpCampaignHandler implements ICommandHandler<SetUpCampaignCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  async execute({
    input
  }: SetUpCampaignCommand): Promise<
    UseCaseResult<CampaignRecord, SystemNotInstalled | EmptyCampaignName>
  > {
    const { systemId, systemVersion, playMode } = input;
    const name = input.name.trim();
    const installed = await this.queryBus.execute(new ListInstalledSystemsQuery());

    if (!findInstalledSystem(installed, systemId, systemVersion)) {
      return { ok: false, error: { kind: 'system_not_installed', systemId, systemVersion } };
    }

    if (!name) {
      return { ok: false, error: { kind: 'empty_campaign_name' } };
    }

    const campaign = await this.commandBus.execute(
      new CreateCampaignCommand({
        name,
        playMode,
        pin: { systemModuleId: systemId, systemModuleVersion: systemVersion }
      })
    );

    return { ok: true, value: campaign };
  }
}
