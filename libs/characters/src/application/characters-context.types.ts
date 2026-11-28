import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import type {
  AdvancementDerivedStateLookup,
  OwnedRuntimeCollectionsLookup
} from './ports/characters.ports';

/**
 * A campaign as the character services play it: its context, and the rules data its caller
 * supplies because no system module holds it as data. Both are required keys, so a caller states
 * them even when it has none: a system that compiles advancement fails without
 * `advancementDerivedStateLookup`, and without `ownedRuntimeCollectionsLookup` every item move and
 * power preparation is legal.
 */
export interface CharactersCampaignContext extends CampaignContext {
  readonly advancementDerivedStateLookup: AdvancementDerivedStateLookup | undefined;
  readonly ownedRuntimeCollectionsLookup: OwnedRuntimeCollectionsLookup | undefined;
}

/** A session of a campaign, with the rules data of `CharactersCampaignContext`. */
export interface CharactersSessionContext extends SessionContext, CharactersCampaignContext {}
