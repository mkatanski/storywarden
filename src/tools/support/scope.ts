import type { RuntimeSubjectRef } from '../../runtime-subjects/types.js';
import type { CharacterRecord, ToolContext } from '../context.js';

type ScopeContext = Pick<
  ToolContext,
  'characters' | 'campaignId' | 'systemModuleId' | 'systemModuleVersion'
>;

export function assertScopedCharacter(ctx: ScopeContext, characterId: string): CharacterRecord {
  const character = ctx.characters.get(characterId);

  if (
    !character ||
    character.campaignId !== ctx.campaignId ||
    character.systemModuleId !== ctx.systemModuleId ||
    character.systemModuleVersion !== ctx.systemModuleVersion
  ) {
    throw new Error(`Character not found: ${characterId}`);
  }

  return character;
}

export function assertScopedSubject(
  ctx: ScopeContext,
  subject: RuntimeSubjectRef
): RuntimeSubjectRef {
  if (subject.kind === 'character') {
    assertScopedCharacter(ctx, subject.id);
  }

  return subject;
}

export function assertScopedCollectionOwner(
  ctx: ScopeContext,
  owner: RuntimeSubjectRef
): RuntimeSubjectRef {
  if (owner.kind !== 'character') {
    throw new Error(`Phase 1 owned runtime collections only support character owners`);
  }

  assertScopedCharacter(ctx, owner.id);

  return owner;
}
