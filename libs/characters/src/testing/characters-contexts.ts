import type { SystemModulePin, TurnMetadata } from '@storywarden/shared/domain';
import type {
  CharactersCampaignContext,
  CharactersSessionContext
} from '../application/characters-context.types';
import type {
  AdvancementDerivedStateLookup,
  OwnedRuntimeCollectionsLookup
} from '../application/ports/characters.ports';

/** The campaign of a spec, pinned to `example-fantasy@0.2.0` unless it says otherwise. */
export function charactersCampaign(
  campaignId: string,
  options: {
    system?: SystemModulePin;
    advancementDerivedStateLookup?: AdvancementDerivedStateLookup;
    ownedRuntimeCollectionsLookup?: OwnedRuntimeCollectionsLookup;
  } = {}
): CharactersCampaignContext {
  return {
    campaignId,
    system: options.system ?? { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
    advancementDerivedStateLookup: options.advancementDerivedStateLookup,
    ownedRuntimeCollectionsLookup: options.ownedRuntimeCollectionsLookup
  };
}

/** A session of a spec's campaign, with the turn in progress when it has one. */
export function charactersSession(
  campaign: CharactersCampaignContext,
  sessionId: string,
  turn?: TurnMetadata
): CharactersSessionContext {
  return { ...campaign, sessionId, ...(turn ? { turn } : {}) };
}
