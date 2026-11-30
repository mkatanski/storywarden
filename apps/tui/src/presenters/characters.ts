import type { CharacterReloaded, CharacterSummary, DraftChoiceOutcome } from '@storywarden/play';

export function presentCharacterList(characters: CharacterSummary[]): string {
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

/**
 * The reloaded character, then each item the reload moved back to carried and each power it
 * unprepared, because the reloaded sheet no longer allows them, with the module's reason.
 */
export function presentCharacterReloaded(
  result: Pick<CharacterReloaded, 'displayName' | 'itemsMovedToCarried' | 'removedPreparedPowers'>
): string {
  return [
    `Character reloaded: ${result.displayName}`,
    ...result.itemsMovedToCarried.map(
      ({ itemRef, from, reason }) =>
        `Moved back to carried: ${itemRef.id} (was ${from.assignmentKey ? `${from.location} as ${from.assignmentKey}` : from.location}): ${reason}`
    ),
    ...result.removedPreparedPowers.map(
      ({ powerRef, reason }) => `Unprepared: ${powerRef.id}: ${reason}`
    )
  ].join('\n');
}
