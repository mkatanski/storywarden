import { Injectable } from '@nestjs/common';
import type { CampaignContext } from '@storywarden/shared/domain';
import { CharacterRepository } from '@storywarden/characters';
import { CampaignRepository } from '@storywarden/campaigns';
import { NarrativeRefRepository } from './ports/narrative-ref.repository';
import type { NarrativeRef } from '../domain/narrative.types';

/**
 * Checks that a typed narrative ref points at something in a campaign: the campaign itself, one
 * of its characters, or one of its active NPC or location refs.
 */
@Injectable()
export class NarrativeRefResolver {
  constructor(
    private readonly campaigns: CampaignRepository,
    private readonly characters: CharacterRepository,
    private readonly narrativeRefs: NarrativeRefRepository
  ) {}

  /** Returns the ref unchanged, or throws if it does not resolve in the campaign. */
  assertResolvable(campaign: CampaignContext, ref: NarrativeRef): NarrativeRef {
    const { campaignId } = campaign;

    if (ref.kind === 'campaign') {
      if (ref.id !== campaignId || !this.campaigns.get(ref.id)) {
        throw new Error(`Narrative ref not found: ${ref.kind}:${ref.id}`);
      }

      return ref;
    }

    if (ref.kind === 'character') {
      const character = this.characters.get(ref.id);

      if (!character || character.campaignId !== campaignId) {
        throw new Error(`Narrative ref not found: ${ref.kind}:${ref.id}`);
      }

      return ref;
    }

    const narrativeRef = this.narrativeRefs.get(campaignId, ref.kind, ref.id);

    if (!narrativeRef || narrativeRef.status !== 'active') {
      throw new Error(`Narrative ref not found: ${ref.kind}:${ref.id}`);
    }

    return ref;
  }
}
