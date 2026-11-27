import { describe, it, vi } from 'vitest';
import { expect } from '../../../support/expect.js';
import type { CharacterScope } from '#domains/actors/characters/character-scope.js';
import type { StoredRuntimeCharacter } from '#domains/actors/characters/character-repository.js';
import { OwnedCollectionLegality } from '#domains/actors/owned-collections/collection-legality.js';
import type { OwnedItemInstance } from '#domains/actors/owned-collections/types.js';
import type { OwnedRuntimeCollectionsLookup } from '#domains/actors/ports.js';

const owner = { kind: 'character', id: 'pc_1' } as const;
const bless = { kind: 'spell', id: 'bless' };

const hero: StoredRuntimeCharacter = {
  id: 'pc_1',
  campaignId: 'campaign-1',
  systemModuleId: 'example-fantasy',
  systemModuleVersion: '0.2.0',
  kind: 'player',
  sheetVersion: 1,
  sourceLibraryId: undefined,
  moduleSheet: {},
  derivedCache: {},
  moduleSheetJson: '{}',
  derivedCacheJson: '{}'
};

const shield: OwnedItemInstance = {
  id: 'item_1',
  owner,
  itemRef: { kind: 'item', id: 'shield' },
  quantity: 1,
  location: 'equipped',
  assignmentKey: 'off_hand',
  moduleState: {},
  createdAt: '2026-11-27T10:00:00.000Z',
  updatedAt: '2026-11-27T10:00:00.000Z'
};

function legalityWith(lookup: OwnedRuntimeCollectionsLookup) {
  const require = vi.fn((id: string) => {
    if (id !== hero.id) {
      throw new Error(`Character not found: ${id}`);
    }

    return hero;
  });
  const characters: Pick<CharacterScope, 'require'> = { require };

  return { require, legality: new OwnedCollectionLegality(characters, lookup) };
}

describe('OwnedCollectionLegality', () => {
  it('asks the lookup about the item at its next location and assignment', () => {
    const isItemAssignmentLegal = vi.fn(() => true);
    const { legality } = legalityWith({ isItemAssignmentLegal });

    legality.validateItemLocation({
      owner,
      item: shield,
      location: 'assigned',
      assignmentKey: 'back'
    });
    legality.validateItemLocation({ owner, item: shield, location: 'carried' });
    legality.validateItemLocation({ owner, item: shield, location: 'equipped' });

    expect(isItemAssignmentLegal.mock.calls).toEqual([
      [{ character: hero, item: { ...shield, location: 'assigned', assignmentKey: 'back' } }],
      [{ character: hero, item: { ...shield, location: 'carried', assignmentKey: undefined } }],
      [{ character: hero, item: { ...shield, location: 'equipped' } }]
    ]);
  });

  it('throws on an illegal item assignment', () => {
    const { legality } = legalityWith({ isItemAssignmentLegal: () => false });

    expect(() => {
      legality.validateItemLocation({ owner, item: shield, location: 'equipped' });
    }).toThrow('Illegal item assignment for item:shield at equipped');
  });

  it('throws on an illegal power preparation, passing the granted and prepared powers', () => {
    const isPreparationLegal = vi.fn(() => false);
    const { legality } = legalityWith({ isPreparationLegal });

    expect(() => {
      legality.validatePreparedPower({
        owner,
        powerRef: bless,
        grantedPowerRefs: [bless],
        preparedPowerRefs: []
      });
    }).toThrow('Illegal power preparation: spell:bless');
    expect(isPreparationLegal).toHaveBeenCalledWith({
      character: hero,
      powerRef: bless,
      grantedPowerRefs: [bless],
      preparedPowerRefs: []
    });
  });

  it('requires the character to be in scope when the lookup has the rule', () => {
    const { legality } = legalityWith({ isItemAssignmentLegal: () => true });

    expect(() => {
      legality.validateItemLocation({
        owner: { kind: 'character', id: 'pc_other' },
        item: shield,
        location: 'equipped'
      });
    }).toThrow('Character not found: pc_other');
  });

  it('allows everything, without looking the character up, for a rule the lookup lacks', () => {
    const { require, legality } = legalityWith({});

    legality.validateItemLocation({ owner, item: shield, location: 'equipped' });
    legality.validatePreparedPower({
      owner,
      powerRef: bless,
      grantedPowerRefs: [bless],
      preparedPowerRefs: []
    });

    expect(require).not.toHaveBeenCalled();
  });
});
