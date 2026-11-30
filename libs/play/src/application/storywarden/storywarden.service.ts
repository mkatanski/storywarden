import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ListInstalledSystemsQuery } from '@storywarden/game-systems';
import type { Storywarden } from '../api/handles.types';
import { CharacterHandles } from '../characters/campaign-characters';
import { EndSessionWithoutWrapUpCommand } from '../commands/end-session-without-wrap-up.command';
import { LiveSessions } from '../live-session/live-sessions';
import { listCampaignSummaries } from './campaign-records';
import { createCampaign, resumeCampaign } from './campaigns';
import { toSystemSummaries } from './systems';
import type { StorywardenContext, StorywardenOptions } from './storywarden.types';

/**
 * The use-cases facade of the application context: its system modules, its campaigns, the
 * onboarding and session handles they open, and the end of a campaign's open session that no handle
 * plays, all on the context's one connection and in its data directory. Each operation dispatches
 * the commands and queries of play and the other contexts.
 * The app that created the context closes it, after which none of them can be used.
 */
@Injectable()
export class StorywardenService {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly characterHandles: CharacterHandles,
    private readonly liveSessions: LiveSessions
  ) {}

  /** The facade's operations; specs pass the options, the app none. */
  open(options: StorywardenOptions = {}): Storywarden {
    const context: StorywardenContext = {
      options,
      commandBus: this.commandBus,
      queryBus: this.queryBus,
      characterHandles: this.characterHandles,
      liveSessions: this.liveSessions
    };

    return {
      listSystems: async () =>
        toSystemSummaries(await this.queryBus.execute(new ListInstalledSystemsQuery())),
      listCampaigns: () => listCampaignSummaries(this.queryBus),
      createCampaign: (input) => createCampaign(context, input),
      resumeCampaign: (campaignId) => resumeCampaign(context, campaignId),
      endSessionWithoutWrapUp: (campaignId) =>
        this.commandBus.execute(new EndSessionWithoutWrapUpCommand(campaignId))
    };
  }
}
