import { describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { CharacterScope } from '../characters/character-scope';
import { CharacterRepository } from '../ports/character.repository';
import type {
  CharacterIdRow,
  CharacterSummary,
  StoredRuntimeCharacter
} from '../../domain/character.types';
import { OwnedCollectionLegality } from './owned-collection-legality';
import type { OwnedItemInstance } from '../../domain/owned-collection.types';
import type { OwnedRuntimeCollectionsLookup } from '../ports/character-rules-lookups.port';
import { charactersCampaign } from '../../testing/characters-contexts';
import { StaticCharacterRulesLookups } from '../../testing/characters-systems';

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

/** The stored characters of a campaign with only `hero`. */
class HeroRepository extends CharacterRepository {
  override upsert(): void {
    throw new Error('The legality checks only read characters.');
  }

  override get(id: string): StoredRuntimeCharacter | null {
    return id === hero.id ? hero : null;
  }

  override listByCampaign(): CharacterIdRow[] {
    return [{ id: hero.id }];
  }

  override listSummaries(): CharacterSummary[] {
    return [];
  }
}

/** The legality checks of hero's campaign, whose pinned module serves `lookup`. */
function legalityWith(lookup: OwnedRuntimeCollectionsLookup) {
  const characters = new CharacterScope(new HeroRepository());
  const require = vi.spyOn(characters, 'require');
  const campaign = charactersCampaign(hero.campaignId);
  const legality = new OwnedCollectionLegality(
    characters,
    new StaticCharacterRulesLookups({ ownedRuntimeCollectionsLookup: lookup })
  );

  return { require, campaign, legality };
}

describe('OwnedCollectionLegality', () => {
  it('asks the lookup about the item at its next location and assignment', () => {
    const isItemAssignmentLegal = vi.fn(() => true);
    const { campaign, legality } = legalityWith({ isItemAssignmentLegal });

    legality.validateItemLocation(campaign, {
      owner,
      item: shield,
      location: 'assigned',
      assignmentKey: 'back'
    });
    legality.validateItemLocation(campaign, { owner, item: shield, location: 'carried' });
    legality.validateItemLocation(campaign, { owner, item: shield, location: 'equipped' });

    expect(isItemAssignmentLegal.mock.calls).toEqual([
      [{ character: hero, item: { ...shield, location: 'assigned', assignmentKey: 'back' } }],
      [{ character: hero, item: { ...shield, location: 'carried', assignmentKey: undefined } }],
      [{ character: hero, item: { ...shield, location: 'equipped' } }]
    ]);
  });

  it('throws on an illegal item assignment', () => {
    const { campaign, legality } = legalityWith({ isItemAssignmentLegal: () => false });

    expect(() => {
      legality.validateItemLocation(campaign, { owner, item: shield, location: 'equipped' });
    }).toThrow('Illegal item assignment for item:shield at equipped');
  });

  it('throws on an illegal power preparation, passing the granted and prepared powers', () => {
    const isPreparationLegal = vi.fn(() => false);
    const { campaign, legality } = legalityWith({ isPreparationLegal });

    expect(() => {
      legality.validatePreparedPower(campaign, {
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
    const { campaign, legality } = legalityWith({ isItemAssignmentLegal: () => true });

    expect(() => {
      legality.validateItemLocation(campaign, {
        owner: { kind: 'character', id: 'pc_other' },
        item: shield,
        location: 'equipped'
      });
    }).toThrow('Character not found: pc_other');
  });

  it('allows everything, without looking the character up, for a rule the lookup lacks', () => {
    const { require, campaign, legality } = legalityWith({});

    legality.validateItemLocation(campaign, { owner, item: shield, location: 'equipped' });
    legality.validatePreparedPower(campaign, {
      owner,
      powerRef: bless,
      grantedPowerRefs: [bless],
      preparedPowerRefs: []
    });

    expect(require).not.toHaveBeenCalled();
  });
});
