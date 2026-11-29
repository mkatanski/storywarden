import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import * as z from 'zod';
import { playModeSchema } from '@storywarden/campaigns';
import { nonEmptyStringInputSchema } from '@storywarden/core/mcp';
import { ListInstalledSystemsQuery } from '@storywarden/game-systems';
import { toCampaignInfo } from '../../application/campaign-info';
import { SetUpCampaignCommand } from '../../application/commands/set-up-campaign.command';
import { GetCampaignToPlayQuery } from '../../application/queries/get-campaign-to-play.query';
import { listCampaignSummaries } from '../../application/storywarden/campaign-records';
import { toSystemSummaries } from '../../application/storywarden/systems';
import { campaignInfoSchema, sessionInfoSchema } from './dto/host.dto';
import type { HostConnection } from './host-connection';
import { HostTool } from './host-tool.decorator';
import { toSessionInfo } from './host-views';

const listSystemsInput = z.object({});

const listSystemsOutput = z.object({
  systems: z.array(
    z.object({
      id: z.string().min(1),
      version: z.string().min(1),
      displayName: z.string().min(1),
      defaultLocale: z.string().min(1),
      supportedLocales: z.array(z.string().min(1))
    })
  )
});

const listCampaignsInput = z.object({});

const listCampaignsOutput = z.object({
  campaigns: z.array(
    campaignInfoSchema.extend({
      latestSession: z.object({ title: z.string(), status: z.string() }).nullable()
    })
  )
});

const createCampaignInput = z.object({
  systemId: nonEmptyStringInputSchema,
  systemVersion: nonEmptyStringInputSchema,
  name: nonEmptyStringInputSchema,
  playMode: playModeSchema
});

const chooseCampaignInput = z.object({
  campaignId: nonEmptyStringInputSchema
});

const chosenCampaignOutput = z.object({
  campaign: campaignInfoSchema,
  session: sessionInfoSchema.nullable()
});

/**
 * The host tools for the installed system modules and the campaigns: list them, create a campaign
 * and choose the campaign the connection plays, through the use cases the TUI's facade runs
 * (`SetUpCampaignCommand`, `GetCampaignToPlayQuery`). Creating and choosing change which campaign
 * the connection plays; the campaign it played before keeps its open session for when it is
 * chosen again.
 */
@Injectable()
export class HostCampaignTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  @HostTool({
    name: 'list_systems',
    description: 'List the installed system modules a new campaign can be pinned to.',
    input: listSystemsInput,
    output: listSystemsOutput,
    readOnly: true
  })
  async listSystems(): Promise<z.output<typeof listSystemsOutput>> {
    return {
      systems: toSystemSummaries(await this.queryBus.execute(new ListInstalledSystemsQuery()))
    };
  }

  @HostTool({
    name: 'list_campaigns',
    description: "List the player's campaigns, each with its most recent session.",
    input: listCampaignsInput,
    output: listCampaignsOutput,
    readOnly: true
  })
  async listCampaigns(): Promise<z.output<typeof listCampaignsOutput>> {
    return { campaigns: await listCampaignSummaries(this.queryBus) };
  }

  @HostTool({
    name: 'create_campaign',
    description:
      'Create a campaign pinned to an installed system module (see list_systems) and choose it; ' +
      'a session open in another campaign stays open for when that one is chosen again. Play ' +
      'modes: solo, kids, mixed. Then add a playable character and call open_session.',
    input: createCampaignInput,
    output: chosenCampaignOutput
  })
  async createCampaign(
    input: z.output<typeof createCampaignInput>,
    connection: HostConnection
  ): Promise<z.output<typeof chosenCampaignOutput>> {
    const created = await this.commandBus.execute(new SetUpCampaignCommand(input));

    if (!created.ok) {
      const { error } = created;

      throw new Error(
        error.kind === 'system_not_installed'
          ? `Installed system not found: ${error.systemId}@${error.systemVersion}; see list_systems.`
          : 'Campaign name cannot be empty.'
      );
    }

    return { campaign: toCampaignInfo(connection.choose(created.value).campaign), session: null };
  }

  @HostTool({
    name: 'choose_campaign',
    description:
      'Choose the campaign to play (see list_campaigns), to work on its characters and open its ' +
      'session. It changes no stored data, only what this connection plays: a session open in ' +
      'another campaign stays open for when that one is chosen again.',
    input: chooseCampaignInput,
    output: chosenCampaignOutput,
    readOnly: true
  })
  async chooseCampaign(
    { campaignId }: z.output<typeof chooseCampaignInput>,
    connection: HostConnection
  ): Promise<z.output<typeof chosenCampaignOutput>> {
    const found = await this.queryBus.execute(new GetCampaignToPlayQuery(campaignId));

    if (!found.ok) {
      throw new Error(`Campaign not found: ${campaignId}; see list_campaigns.`);
    }

    const chosen = connection.choose(found.value);

    return { campaign: toCampaignInfo(chosen.campaign), session: toSessionInfo(chosen.session) };
  }
}
