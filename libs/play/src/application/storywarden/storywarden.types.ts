import type { AgentRuntime } from '@storywarden/core/ai';
import type { EnvInput } from '@storywarden/core/config';
import type { AdvancementDerivedStateProviderRegistry } from '@storywarden/characters';
import type { LiveSessionOptions } from '../live-session/live-session.types';
import type { AppScope } from '../scopes';

/**
 * What the app passes to the facade: its paths (`AppPaths`), and what tests inject instead of the
 * real ones: the agent runtime, character suggestions and system lookups.
 */
export type StorywardenOptions = Pick<
  LiveSessionOptions,
  | 'systemsRoot'
  | 'mcpServerEntry'
  | 'advancementDerivedStateLookup'
  | 'agentRuntime'
  | 'generateCharacterSuggestion'
>;

/** A `campaigns` row, as the campaign repository returns it. */
export type { CampaignRecord } from '@storywarden/campaigns';

/** Configuration and app scope of one facade instance, shared by its operations. */
export type StorywardenContext = {
  env: EnvInput;
  /** The app's options, with the application context's agent runtime. */
  options: StorywardenOptions & { agentRuntime: AgentRuntime };
  /** The process's one app scope; its `dataDir` is the facade's data directory. */
  appScope: AppScope;
  /** The provider registry every module load and campaign scope of this facade uses. */
  advancementProviders: AdvancementDerivedStateProviderRegistry;
};
