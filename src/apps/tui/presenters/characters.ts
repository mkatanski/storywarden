import type { DraftChoiceOutcome, SessionHandle } from '#use-cases/index.js';

type CharacterSummaries = ReturnType<SessionHandle['characters']['list']>;

export function presentCharacterList(characters: CharacterSummaries): string {
  if (characters.length === 0) {
    return 'No characters in campaign.';
  }

  return characters.map((entry) => `${entry.displayName}: ${entry.summary.join(' | ')}`).join('\n');
}

export function presentCharacterImported(characterId: string): string {
  return `Character imported: ${characterId}`;
}

export function presentDraftStarted(draft: { nextPrompt: string | null }): string {
  return draft.nextPrompt ?? 'Character draft started.';
}

export function presentDraftOutcome(outcome: DraftChoiceOutcome): string {
  if (outcome.status === 'completed') {
    return `Character draft completed: ${outcome.characterId}`;
  }

  return outcome.draft.nextPrompt ?? 'Character draft continued.';
}

export function presentCharacterExported(result: { filePath: string }): string {
  return `Character exported: ${result.filePath}`;
}

export function presentCharacterReloaded(result: { displayName: string }): string {
  return `Character reloaded: ${result.displayName}`;
}
