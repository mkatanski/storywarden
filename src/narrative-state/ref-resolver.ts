import type { NarrativeRef } from './service.js';

export function createNarrativeRefResolver(input: {
  campaignId: string;
  campaigns: {
    get(id: string): { id: string } | null;
  };
  characters: {
    get(id: string): { id: string; campaignId: string } | null;
  };
  narrativeRefs: {
    get(
      campaignId: string,
      refKind: 'npc' | 'location',
      refId: string
    ): { status: 'active' | 'retired' } | null;
  };
}) {
  return {
    assertResolvable(ref: NarrativeRef) {
      if (ref.kind === 'campaign') {
        if (ref.id !== input.campaignId || !input.campaigns.get(ref.id)) {
          throw new Error(`Narrative ref not found: ${ref.kind}:${ref.id}`);
        }

        return ref;
      }

      if (ref.kind === 'character') {
        const character = input.characters.get(ref.id);

        if (!character || character.campaignId !== input.campaignId) {
          throw new Error(`Narrative ref not found: ${ref.kind}:${ref.id}`);
        }

        return ref;
      }

      const narrativeRef = input.narrativeRefs.get(input.campaignId, ref.kind, ref.id);

      if (!narrativeRef || narrativeRef.status !== 'active') {
        throw new Error(`Narrative ref not found: ${ref.kind}:${ref.id}`);
      }

      return ref;
    }
  };
}
