import { Injectable } from '@nestjs/common';
import { CampaignPolicyFiles, CampaignRepository, SessionRepository } from '@storywarden/campaigns';
import type { EnvInput } from '@storywarden/core/config';
import { TransactionRunner } from '@storywarden/core/database';
import { GameSystemRegistry } from '@storywarden/game-systems';
import type { Storywarden } from '../api/handles.types';
import { CharacterHandles } from '../characters/campaign-characters';
import { LiveSessions } from '../live-session/live-sessions';
import { listCampaignSummaries } from './campaign-records';
import { createCampaign, resumeCampaign } from './campaigns';
import { listSystemSummaries } from './systems';
import type { StorywardenContext, StorywardenOptions } from './storywarden.types';

/** The facade's operations, without `dispose`, which closes the application context. */
export type StorywardenOperations = Omit<Storywarden, 'dispose'>;

/**
 * The use-cases facade of the application context: its system modules, its campaigns, and the
 * onboarding and session handles they open, all on the context's one connection and in its data
 * directory.
 */
@Injectable()
export class StorywardenService {
  constructor(
    private readonly transaction: TransactionRunner,
    private readonly systems: GameSystemRegistry,
    private readonly campaigns: CampaignRepository,
    private readonly policyFiles: CampaignPolicyFiles,
    private readonly sessions: SessionRepository,
    private readonly characterHandles: CharacterHandles,
    private readonly liveSessions: LiveSessions
  ) {}

  /** The facade's operations for the app's environment and options. */
  open(env: EnvInput, options: StorywardenOptions): StorywardenOperations {
    const context: StorywardenContext = {
      env,
      options,
      transaction: this.transaction,
      systems: this.systems,
      campaigns: this.campaigns,
      policyFiles: this.policyFiles,
      sessions: this.sessions,
      characterHandles: this.characterHandles,
      liveSessions: this.liveSessions
    };

    return {
      listSystems: () => listSystemSummaries(this.systems),
      listCampaigns: () => listCampaignSummaries(context),
      createCampaign: (input) => createCampaign(context, input),
      resumeCampaign: (campaignId) => resumeCampaign(context, campaignId)
    };
  }
}
