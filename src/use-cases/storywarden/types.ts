import type { EnvInput } from '#infra/config/env.js';
import type { AdvancementDerivedStateProviderRegistry } from '#domains/actors/index.js';
import type { Storage } from '#composition/index.js';
import type { LiveSessionOptions } from '../live-session/types.js';

/** What tests inject into the facade: the agent runtime, character suggestions and system lookups. */
export type StorywardenOptions = Pick<
  LiveSessionOptions,
  'advancementDerivedStateLookup' | 'agentRuntime' | 'generateCharacterSuggestion'
>;

/** A `campaigns` row, as the campaign repository returns it. */
export type CampaignRecord = NonNullable<ReturnType<Storage['repos']['campaigns']['get']>>;

/** Configuration and storage of one facade instance, shared by its operations. */
export type StorywardenContext = {
  env: EnvInput;
  options: StorywardenOptions;
  dataDir: string;
  storage: Storage;
  /** The provider registry every module load and campaign runtime of this facade uses. */
  advancementProviders: AdvancementDerivedStateProviderRegistry;
};
