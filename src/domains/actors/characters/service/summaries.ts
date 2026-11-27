import type { CharacterSummary } from '#shared/core-types.js';
import { summarizeModuleSheet } from '../summary.js';
import type { CharacterServiceOptions } from './types.js';

/** Stored summaries, overridden by summaries freshly computed from each module sheet. */
export function listCharacterSummaries(
  options: Pick<CharacterServiceOptions, 'repo' | 'system'>,
  campaignId: string
): CharacterSummary[] {
  const summaries = new Map(
    options.repo.listSummaries(campaignId).map((summary) => [summary.id, summary] as const)
  );

  for (const { id } of options.repo.listByCampaign(campaignId)) {
    const character = options.repo.get(id);

    if (character) {
      summaries.set(id, summarizeModuleSheet(character, options.system.character.mappings));
    }
  }

  return Array.from(summaries.values());
}
