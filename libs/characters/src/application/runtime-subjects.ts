import type { CharacterScope } from './characters/character-scope';
import type { CampaignContext, RuntimeSubjectRef } from '@storywarden/shared/domain';

// The runtime subjects the tools act on. A subject's scope check is `RuntimeSubjectScope`; only a
// character in the campaign's character scope owns a collection (`CharacterScope.require`, which
// throws `Character not found: <id>` otherwise), which the owned item and power handlers check.

/** The runtime subject of one character. */
export function characterSubject(characterId: string): RuntimeSubjectRef {
  return { kind: 'character', id: characterId };
}

/** Checks the owner of an owned runtime collection: only a character in scope may own one. */
export function assertScopedCollectionOwner(
  characterScope: Pick<CharacterScope, 'require'>,
  campaign: CampaignContext,
  owner: RuntimeSubjectRef
): RuntimeSubjectRef {
  if (owner.kind !== 'character') {
    throw new Error('Owned runtime collections only support character owners');
  }

  characterScope.require(campaign, owner.id);

  return owner;
}
