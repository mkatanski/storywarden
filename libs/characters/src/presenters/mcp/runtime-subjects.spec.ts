import { describe, it } from 'vitest';
import { expect, notStubbed } from '@storywarden/shared/testing';
import { fakeStoredCharacter } from '../../testing/fake-stored-character';
import { CharacterScope } from '../../application/characters/character-scope';
import { assertScopedCollectionOwner, assertScopedSubject } from './runtime-subjects';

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

// The real character scope the tools receive, over the records above.
const characterScope = new CharacterScope(
  {
    get: (id) => characterRecords.get(id) ?? null,
    listByCampaign: notStubbed('characters.listByCampaign'),
    listSummaries: notStubbed('characters.listSummaries')
  },
  { campaignId: 'campaign-1', systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' }
);

describe('runtime subject scope checks', () => {
  it('returns a character pinned to the campaign and module coordinates', () => {
    expect(characterScope.require('pc-1')).toEqual(scopedCharacter);
  });

  it.each(['pc-other-campaign', 'pc-other-module', 'pc-other-version', 'pc-missing'])(
    'rejects %s as not found',
    (characterId) => {
      expect(() =>
        assertScopedSubject(characterScope, { kind: 'character', id: characterId })
      ).toThrow(`Character not found: ${characterId}`);
    }
  );

  it('checks character subjects and passes encounter-entity subjects through', () => {
    expect(assertScopedSubject(characterScope, { kind: 'character', id: 'pc-1' })).toEqual({
      kind: 'character',
      id: 'pc-1'
    });
    expect(() =>
      assertScopedSubject(characterScope, { kind: 'character', id: 'pc-other-campaign' })
    ).toThrow('Character not found: pc-other-campaign');
    expect(
      assertScopedSubject(characterScope, { kind: 'encounter_entity', id: 'goblin-1' })
    ).toEqual({
      kind: 'encounter_entity',
      id: 'goblin-1'
    });
  });

  it('accepts only scoped character owners for owned collections', () => {
    expect(assertScopedCollectionOwner(characterScope, { kind: 'character', id: 'pc-1' })).toEqual({
      kind: 'character',
      id: 'pc-1'
    });
    expect(() =>
      assertScopedCollectionOwner(characterScope, { kind: 'character', id: 'pc-other-module' })
    ).toThrow('Character not found: pc-other-module');
    expect(() =>
      assertScopedCollectionOwner(characterScope, { kind: 'encounter_entity', id: 'goblin-1' })
    ).toThrow('Owned runtime collections only support character owners');
  });
});
