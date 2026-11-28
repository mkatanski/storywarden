import type { CharacterRepository } from '@storywarden/characters';
import type { CampaignRepository } from '@storywarden/campaigns';
import type { NarrativeRefRepository } from '../infrastructure/persistence/sqlite-narrative-ref.repository';
import type { NarrativeRef } from '../domain/narrative.types';

export type NarrativeRefResolverDeps = {
  campaignId: string;
  campaigns: Pick<CampaignRepository, 'get'>;
  characters: Pick<CharacterRepository, 'get'>;
  narrativeRefs: Pick<NarrativeRefRepository, 'get'>;
};

/**
 * Checks that a typed narrative ref points at something in one campaign: the campaign itself, one
 * of its characters, or one of its active NPC or location refs.
 */
export class NarrativeRefResolver {
  constructor(private readonly deps: NarrativeRefResolverDeps) {}

  /** Returns the ref unchanged, or throws if it does not resolve in the campaign. */
  assertResolvable(ref: NarrativeRef): NarrativeRef {
    const { campaignId } = this.deps;

    if (ref.kind === 'campaign') {
      if (ref.id !== campaignId || !this.deps.campaigns.get(ref.id)) {
        throw new Error(`Narrative ref not found: ${ref.kind}:${ref.id}`);
      }

      return ref;
    }

    if (ref.kind === 'character') {
      const character = this.deps.characters.get(ref.id);

      if (!character || character.campaignId !== campaignId) {
        throw new Error(`Narrative ref not found: ${ref.kind}:${ref.id}`);
      }

      return ref;
    }

    const narrativeRef = this.deps.narrativeRefs.get(campaignId, ref.kind, ref.id);

    if (!narrativeRef || narrativeRef.status !== 'active') {
      throw new Error(`Narrative ref not found: ${ref.kind}:${ref.id}`);
    }

    return ref;
  }
}
