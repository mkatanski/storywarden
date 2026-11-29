import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import * as z from 'zod';
import { CreateCampaignCommand, GetCampaignQuery, playModeSchema } from '@storywarden/campaigns';
import { nonEmptyStringInputSchema, Tool } from '@storywarden/core/mcp';
import { GetSystemModuleQuery, ListInstalledSystemsQuery } from '@storywarden/game-systems';
import { toCampaignInfo } from '../../application/campaign-info';
import { listCampaignSummaries } from '../../application/storywarden/campaign-records';
import { toSystemSummaries } from '../../application/storywarden/systems';
import { campaignInfoSchema, sessionInfoSchema } from './dto/host.dto';
import type { HostConnection } from './host-connection';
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
 * and choose the campaign the connection plays. Creating and choosing change which campaign the
 * connection plays; choosing another campaign than the one it plays leaves its open session.
 */
@Injectable()
export class HostCampaignTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  @Tool({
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

  @Tool({
    name: 'list_campaigns',
    description: "List the player's campaigns, each with its most recent session.",
    input: listCampaignsInput,
    output: listCampaignsOutput,
    readOnly: true
  })
  async listCampaigns(): Promise<z.output<typeof listCampaignsOutput>> {
    return { campaigns: await listCampaignSummaries(this.queryBus) };
  }

  @Tool({
    name: 'create_campaign',
    description:
      'Create a campaign pinned to an installed system module (see list_systems) and choose it. ' +
      'Play modes: solo, kids, mixed. Then add a playable character and call open_session.',
    input: createCampaignInput,
    output: chosenCampaignOutput
  })
  async createCampaign(
    { systemId, systemVersion, name, playMode }: z.output<typeof createCampaignInput>,
    connection: HostConnection
  ): Promise<z.output<typeof chosenCampaignOutput>> {
    const pin = { systemModuleId: systemId, systemModuleVersion: systemVersion };

    // A system that is not installed fails here, before anything is written.
    await this.queryBus.execute(new GetSystemModuleQuery(pin));

    const campaign = await this.commandBus.execute(
      new CreateCampaignCommand({ name, playMode, pin })
    );

    return { campaign: toCampaignInfo(connection.choose(campaign).campaign), session: null };
  }

  @Tool({
    name: 'choose_campaign',
    description:
      'Choose the campaign to play (see list_campaigns), to work on its characters and open its ' +
      'session. Choosing another campaign leaves the open session.',
    input: chooseCampaignInput,
    output: chosenCampaignOutput,
    readOnly: true
  })
  async chooseCampaign(
    { campaignId }: z.output<typeof chooseCampaignInput>,
    connection: HostConnection
  ): Promise<z.output<typeof chosenCampaignOutput>> {
    const campaign = await this.queryBus.execute(new GetCampaignQuery(campaignId));

    if (!campaign) {
      throw new Error(`Campaign not found: ${campaignId}`);
    }

    // A campaign pinned to a module that is not installed cannot be played.
    await this.queryBus.execute(
      new GetSystemModuleQuery({
        systemModuleId: campaign.systemModuleId,
        systemModuleVersion: campaign.systemModuleVersion
      })
    );

    const chosen = connection.choose(campaign);

    return { campaign: toCampaignInfo(chosen.campaign), session: toSessionInfo(chosen.session) };
  }
}
