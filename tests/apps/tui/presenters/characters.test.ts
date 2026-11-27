import { describe, expect, it } from 'vitest';
import {
  presentCharacterExported,
  presentCharacterImported,
  presentCharacterList,
  presentCharacterReloaded,
  presentDraftOutcome,
  presentDraftStarted
} from '#apps/tui/presenters/characters.js';

describe('presentCharacterList', () => {
  it('reports an empty campaign', () => {
    expect(presentCharacterList([])).toBe('No characters in campaign.');
  });

  it('lists one line per character', () => {
    expect(
      presentCharacterList([
        { id: 'c1', kind: 'pc', displayName: 'Ava', summary: ['Fighter', 'Level 1'] },
        { id: 'c2', kind: 'pc', displayName: 'Bo', summary: ['Rogue'] }
      ])
    ).toBe('Ava: Fighter | Level 1\nBo: Rogue');
  });
});

describe('character messages', () => {
  it('words import, export and reload', () => {
    expect(presentCharacterImported('c1')).toBe('Character imported: c1');
    expect(presentCharacterExported({ filePath: '/x/c1.yaml' })).toBe(
      'Character exported: /x/c1.yaml'
    );
    expect(presentCharacterReloaded({ displayName: 'Ava' })).toBe('Character reloaded: Ava');
  });
});

describe('presentDraftStarted', () => {
  it('shows the next prompt', () => {
    expect(presentDraftStarted({ nextPrompt: 'Pick a class.' })).toBe('Pick a class.');
  });

  it('falls back without a prompt', () => {
    expect(presentDraftStarted({ nextPrompt: null })).toBe('Character draft started.');
  });
});

describe('presentDraftOutcome', () => {
  const draft = { draftId: 'd1', currentStepId: 'step' };

  it('shows the next prompt of a continued draft', () => {
    expect(
      presentDraftOutcome({
        status: 'continued',
        draft: { ...draft, nextPrompt: 'Pick a species.' }
      })
    ).toBe('Pick a species.');
  });

  it('words a continued draft without a prompt', () => {
    expect(
      presentDraftOutcome({ status: 'continued', draft: { ...draft, nextPrompt: null } })
    ).toBe('Character draft continued.');
  });

  it('names the finished character', () => {
    expect(presentDraftOutcome({ status: 'completed', characterId: 'c1' })).toBe(
      'Character draft completed: c1'
    );
  });
});
