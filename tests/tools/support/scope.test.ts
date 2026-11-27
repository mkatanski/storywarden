import { describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import {
  assertScopedCharacter,
  assertScopedCollectionOwner,
  assertScopedSubject
} from '#tools/support/scope.js';
import { createFakeToolContext, fakeStoredCharacter } from './fake-tool-context.js';

const scopedCharacter = fakeStoredCharacter({
  id: 'pc-1',
  campaignId: 'campaign-1',
  systemModuleId: 'example-fantasy',
  systemModuleVersion: '0.2.0'
});

const characterRecords = new Map([
  [scopedCharacter.id, scopedCharacter],
  ['pc-other-campaign', { ...scopedCharacter, id: 'pc-other-campaign', campaignId: 'campaign-2' }],
  [
    'pc-other-module',
    { ...scopedCharacter, id: 'pc-other-module', systemModuleId: 'other-module' }
  ],
  ['pc-other-version', { ...scopedCharacter, id: 'pc-other-version', systemModuleVersion: '9.9.9' }]
]);

const ctx = createFakeToolContext({
  characters: { get: (id) => characterRecords.get(id) ?? null }
});

describe('scope checks', () => {
  it('returns a character pinned to the campaign and module coordinates', () => {
    expect(assertScopedCharacter(ctx, 'pc-1')).toEqual(scopedCharacter);
  });

  it.each(['pc-other-campaign', 'pc-other-module', 'pc-other-version', 'pc-missing'])(
    'rejects %s as not found',
    (characterId) => {
      expect(() => assertScopedCharacter(ctx, characterId)).toThrow(
        `Character not found: ${characterId}`
      );
    }
  );

  it('checks character subjects and passes encounter-entity subjects through', () => {
    expect(assertScopedSubject(ctx, { kind: 'character', id: 'pc-1' })).toEqual({
      kind: 'character',
      id: 'pc-1'
    });
    expect(() => assertScopedSubject(ctx, { kind: 'character', id: 'pc-other-campaign' })).toThrow(
      'Character not found: pc-other-campaign'
    );
    expect(assertScopedSubject(ctx, { kind: 'encounter_entity', id: 'goblin-1' })).toEqual({
      kind: 'encounter_entity',
      id: 'goblin-1'
    });
  });

  it('accepts only scoped character owners for owned collections', () => {
    expect(assertScopedCollectionOwner(ctx, { kind: 'character', id: 'pc-1' })).toEqual({
      kind: 'character',
      id: 'pc-1'
    });
    expect(() =>
      assertScopedCollectionOwner(ctx, { kind: 'character', id: 'pc-other-module' })
    ).toThrow('Character not found: pc-other-module');
    expect(() =>
      assertScopedCollectionOwner(ctx, { kind: 'encounter_entity', id: 'goblin-1' })
    ).toThrow('Owned runtime collections only support character owners');
  });
});
