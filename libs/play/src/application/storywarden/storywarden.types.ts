import type { EnvInput } from '@storywarden/core/config';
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
 * What the app passes to the facade: its paths (`AppPaths`), and what tests inject instead of the
 * real ones: the agent runtime, character suggestions and the character rules lookups.
 */
export type StorywardenOptions = Pick<
  LiveSessionOptions,
  | 'systemsRoot'
  | 'mcpServerEntry'
  | 'characterRulesLookups'
  | 'agentRuntime'
  | 'generateCharacterSuggestion'
>;

/** A `campaigns` row, as the campaign repository returns it. */
export type { CampaignRecord } from '@storywarden/campaigns';

/**
 * What the facade's operations share: the environment and the app's options, and the providers of
 * the process's one application context, which serve every module load, onboarding handle and
 * session handle of this facade.
 */
export type StorywardenContext = {
  env: EnvInput;
  options: StorywardenOptions;
  transaction: TransactionRunner;
  systems: GameSystemRegistry;
  campaigns: CampaignRepository;
  policyFiles: CampaignPolicyFiles;
  sessions: SessionRepository;
  characterHandles: CharacterHandles;
  liveSessions: LiveSessions;
};
