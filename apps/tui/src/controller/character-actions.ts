import type { CampaignCharacters } from '@storywarden/play';
import {
  presentCharacterExported,
  presentCharacterImported,
  presentCharacterList,
  presentCharacterReloaded,
  presentDraftOutcome,
  presentDraftStarted
} from '../presenters/characters';
import { presentNoCharacters, presentUseCaseError } from '../presenters/errors';

/** Runs one `/character <action>` with the words after the action; returns the system reply. */
export type CharacterAction = (
  characters: CampaignCharacters,
  rest: string[]
) => string | Promise<string>;

/** `/character import <template-id>` */
async function importTemplate(characters: CampaignCharacters, rest: string[]): Promise<string> {
  const templateId = rest.join(' ').trim();

  if (!templateId) {
    return 'Usage: /character import <template-id>';
  }

  return presentCharacterImported((await characters.importTemplate(templateId)).characterId);
}

/** `/character create <prompt>` */
async function startDraft(characters: CampaignCharacters, rest: string[]): Promise<string> {
  const seedPrompt = rest.join(' ').trim();

  if (!seedPrompt) {
    return 'Usage: /character create <prompt>';
  }

  return presentDraftStarted(await characters.startDraft(seedPrompt));
}

/** `/character choose <option-id>` */
async function choose(characters: CampaignCharacters, rest: string[]): Promise<string> {
  const selection = rest.join(' ').trim();

  if (!selection) {
    return characters.activeDraft()?.currentStepId
      ? 'Usage: /character choose <option-id>'
      : presentUseCaseError({ kind: 'no_active_draft' });
  }

  const result = await characters.choose(selection);

  return result.ok ? presentDraftOutcome(result.value) : presentUseCaseError(result.error);
}

/** `/character list` */
async function list(characters: CampaignCharacters): Promise<string> {
  return presentCharacterList(await characters.list());
}

/** `/character export` */
async function exportFirst(characters: CampaignCharacters): Promise<string> {
  const result = await characters.exportFirst();

  return result.ok ? presentCharacterExported(result.value) : presentNoCharacters('export');
}

/** `/character reload` */
async function reloadFirst(characters: CampaignCharacters): Promise<string> {
  const result = await characters.reloadFirst();

  return result.ok ? presentCharacterReloaded(result.value) : presentNoCharacters('reload');
}

/** The character actions offered while onboarding waits for the first playable character. */
export const ONBOARDING_CHARACTER_ACTIONS: ReadonlyMap<string, CharacterAction> = new Map<
  string,
  CharacterAction
>([
  ['import', importTemplate],
  ['create', startDraft],
  ['choose', choose]
]);
export const ONBOARDING_CHARACTER_USAGE = 'Usage: /character <import|create|choose>';

/** The full set of character actions of a live session. */
export const SESSION_CHARACTER_ACTIONS: ReadonlyMap<string, CharacterAction> = new Map<
  string,
  CharacterAction
>([
  ['list', list],
  ['import', importTemplate],
  ['create', startDraft],
  ['choose', choose],
  ['export', exportFirst],
  ['reload', reloadFirst]
]);
export const SESSION_CHARACTER_USAGE =
  'Usage: /character <list|import|create|choose|export|reload>';
