import { Injectable } from '@nestjs/common';
import type { CampaignContext } from '@storywarden/shared/domain';
import {
  AdvancementDerivedStateService,
  type EncounterEntityDerivedCacheSubject
} from '../advancement/advancement-derived-state.service';
import { CharacterRulesLookups } from '../ports/character-rules-lookups.port';

/**
 * The derived caches of encounter entities: what the advancement provider of the campaign's pinned
 * module computes from an entity's module state, read through the lookup the provider builds from
 * the module's compendium. An entity's module state never changes after it is instantiated, so its
 * cache is computed when it is read and never stored. A module without a provider, or whose
 * provider computes none for entities, gives every entity an empty cache.
 */
@Injectable()
export class EncounterEntityDerivedCaches {
  constructor(
    private readonly derivedState: AdvancementDerivedStateService,
    private readonly rulesLookups: CharacterRulesLookups
  ) {}

  /** The entity's derived cache, `{}` when the module computes none. */
  of(
    campaign: CampaignContext,
    entity: EncounterEntityDerivedCacheSubject
  ): Record<string, unknown> {
    if (!this.derivedState.isEnabled(campaign)) {
      return {};
    }

    return (
      this.derivedState.encounterEntityDerivedCache(campaign, {
        entity,
        lookup: this.rulesLookups.advancementDerivedStateLookup(campaign.system)
      }) ?? {}
    );
  }
}
