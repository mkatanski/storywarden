import {
  isCharacterInScope,
  type RuntimeSubjectRef,
  type StoredRuntimeCharacter
} from '#domains/actors/index.js';
import type { ToolContext } from '../context.js';

type ScopeContext = Pick<
  ToolContext,
  'characters' | 'campaignId' | 'systemModuleId' | 'systemModuleVersion'
>;

export function assertScopedCharacter(
  ctx: ScopeContext,
  characterId: string
): StoredRuntimeCharacter {
  const character = ctx.characters.get(characterId);

  if (!isCharacterInScope(character, ctx)) {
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
    throw new Error('Owned runtime collections only support character owners');
  }

  assertScopedCharacter(ctx, owner.id);

  return owner;
}
