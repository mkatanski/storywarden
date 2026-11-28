import type { QueryBus } from '@nestjs/cqrs';
import type { TransactionRunner } from '@storywarden/core/database';
import type {
  CampaignPolicyFiles,
  CampaignRepository,
  SessionRepository
} from '@storywarden/campaigns';
import type { GameSystemRegistry } from '@storywarden/game-systems';
import type { CharacterHandles } from '../characters/campaign-characters';
import type { LiveSessions } from '../live-session/live-sessions';
import type { LiveSessionOptions } from '../live-session/live-session.types';

/**
 * What specs hand the facade instead of what the draft agent suggests for a new character. The
 * app's paths, the agent runtime and the rules lookups are the application context's.
 */
export type StorywardenOptions = Pick<LiveSessionOptions, 'generateCharacterSuggestion'>;

/** A `campaigns` row, as the campaign repository returns it. */
export type { CampaignRecord } from '@storywarden/campaigns';

/**
 * What the facade's operations share: its options, and the providers of the process's one
 * application context, which serve every module load, onboarding handle and session handle of this
 * facade.
 */
export type StorywardenContext = {
  options: StorywardenOptions;
  transaction: TransactionRunner;
  /** Dispatches the queries of the other contexts, such as game-systems' module lookups. */
  queryBus: QueryBus;
  systems: GameSystemRegistry;
  campaigns: CampaignRepository;
  policyFiles: CampaignPolicyFiles;
  sessions: SessionRepository;
  characterHandles: CharacterHandles;
  liveSessions: LiveSessions;
};
