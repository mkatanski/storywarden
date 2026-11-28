import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { Character } from './character';
import { CharacterCreatedEvent } from './events/character-created.event';
import { CharacterDerivedCacheRefreshedEvent } from './events/character-derived-cache-refreshed.event';
import { CharacterSheetReloadedEvent } from './events/character-sheet-reloaded.event';

const newCharacter = {
  id: 'pc_1',
  campaignId: 'cmp_1',
  systemModuleId: 'example-fantasy',
  systemModuleVersion: '0.2.0',
  moduleSheet: { identity: { name: 'Nim' } },
  derivedCache: { summary: ['Scout'] }
};

describe('Character', () => {
  it('starts a character completed from a draft as a player at sheet version 1', () => {
    const character = Character.create(newCharacter);

    expect(character.toRecord()).toEqual({ ...newCharacter, kind: 'player', sheetVersion: 1 });
    expect(character.getUncommittedEvents()).toEqual([
      new CharacterCreatedEvent('pc_1', 'cmp_1', 'created', undefined)
    ]);
  });

  it('keeps the template an imported character came from', () => {
    const character = Character.create({ ...newCharacter, sourceLibraryId: 'apprentice-scout' });

    expect(character.toRecord().sourceLibraryId).toBe('apprentice-scout');
    expect(character.getUncommittedEvents()).toEqual([
      new CharacterCreatedEvent('pc_1', 'cmp_1', 'imported', 'apprentice-scout')
    ]);
  });

  it('restores a stored character without a derived cache with an empty one, and no events', () => {
    const character = Character.restore({
      ...newCharacter,
      kind: 'player',
      sheetVersion: 3,
      derivedCache: undefined
    });

    expect(character.sheetVersion).toBe(3);
    expect(character.campaignId).toBe('cmp_1');
    expect(character.sheet).toEqual({ moduleSheet: newCharacter.moduleSheet, derivedCache: {} });
    expect(character.getUncommittedEvents()).toEqual([]);
  });

  it('takes a reloaded sheet as the next sheet version, with its derived cache', () => {
    const character = Character.restore({ ...newCharacter, kind: 'player', sheetVersion: 1 });
    const moduleSheet = { identity: { name: 'Nim the Bold' } };

    character.reloadSheet(moduleSheet, { summary: ['Scout', 'River watch'] });

    expect(character.toRecord()).toMatchObject({
      sheetVersion: 2,
      moduleSheet,
      derivedCache: { summary: ['Scout', 'River watch'] }
    });
    expect(character.getUncommittedEvents()).toEqual([
      new CharacterSheetReloadedEvent('pc_1', 2, moduleSheet, {
        summary: ['Scout', 'River watch']
      })
    ]);
  });

  it('refreshes its derived cache without a new sheet version', () => {
    const character = Character.restore({ ...newCharacter, kind: 'player', sheetVersion: 2 });

    character.refreshDerivedCache({ defense: { armorClass: 18 } });

    expect(character.toRecord()).toMatchObject({
      sheetVersion: 2,
      moduleSheet: newCharacter.moduleSheet,
      derivedCache: { defense: { armorClass: 18 } }
    });
    expect(character.getUncommittedEvents()).toEqual([
      new CharacterDerivedCacheRefreshedEvent('pc_1', { defense: { armorClass: 18 } })
    ]);
  });
});
