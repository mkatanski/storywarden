import { Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { CampaignPolicyFiles, CampaignRepository, SessionRepository } from '@storywarden/campaigns';
import { TransactionRunner } from '@storywarden/core/database';
import { GameSystemRegistry, ListInstalledSystemsQuery } from '@storywarden/game-systems';
import type { Storywarden } from '../api/handles.types';
import { CharacterHandles } from '../characters/campaign-characters';
import { LiveSessions } from '../live-session/live-sessions';
import { listCampaignSummaries } from './campaign-records';
import { createCampaign, resumeCampaign } from './campaigns';
import { toSystemSummaries } from './systems';
import type { StorywardenContext, StorywardenOptions } from './storywarden.types';

/**
 * The use-cases facade of the application context: its system modules, its campaigns, and the
 * onboarding and session handles they open, all on the context's one connection and in its data
 * directory. The app that created the context closes it, after which none of them can be used.
 */
@Injectable()
export class StorywardenService {
  constructor(
    private readonly transaction: TransactionRunner,
    private readonly queryBus: QueryBus,
    private readonly systems: GameSystemRegistry,
    private readonly campaigns: CampaignRepository,
    private readonly policyFiles: CampaignPolicyFiles,
    private readonly sessions: SessionRepository,
    private readonly characterHandles: CharacterHandles,
    private readonly liveSessions: LiveSessions
  ) {}

  /** The facade's operations; specs pass the options, the app none. */
  open(options: StorywardenOptions = {}): Storywarden {
    const context: StorywardenContext = {
      options,
      transaction: this.transaction,
      queryBus: this.queryBus,
      systems: this.systems,
      campaigns: this.campaigns,
      policyFiles: this.policyFiles,
      sessions: this.sessions,
      characterHandles: this.characterHandles,
      liveSessions: this.liveSessions
    };

    return {
      listSystems: async () =>
        toSystemSummaries(await this.queryBus.execute(new ListInstalledSystemsQuery())),
      listCampaigns: () => listCampaignSummaries(context),
      createCampaign: (input) => createCampaign(context, input),
      resumeCampaign: (campaignId) => resumeCampaign(context, campaignId)
    };
  }
}
