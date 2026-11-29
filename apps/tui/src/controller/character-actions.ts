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

/**
 * The system reply to one `/character <action>`, and whether the action added a character to the
 * campaign: an import, or the last step of a draft. Onboarding starts the first session on it.
 */
export type CharacterActionReply = { text: string; addedCharacter: boolean };

/** Runs one `/character <action>` with the words after the action. */
export type CharacterAction = (
  characters: CampaignCharacters,
  rest: string[]
) => CharacterActionReply | Promise<CharacterActionReply>;

/** A reply of an action that added no character. */
function reply(text: string): CharacterActionReply {
  return { text, addedCharacter: false };
}

/** `/character import <template-id>` */
async function importTemplate(
  characters: CampaignCharacters,
  rest: string[]
): Promise<CharacterActionReply> {
  const templateId = rest.join(' ').trim();

  if (!templateId) {
    return reply('Usage: /character import <template-id>');
  }

  const { characterId } = await characters.importTemplate(templateId);

  return { text: presentCharacterImported(characterId), addedCharacter: true };
}

/** `/character create <prompt>` */
async function startDraft(
  characters: CampaignCharacters,
  rest: string[]
): Promise<CharacterActionReply> {
  const seedPrompt = rest.join(' ').trim();

  if (!seedPrompt) {
    return reply('Usage: /character create <prompt>');
  }

  return reply(presentDraftStarted(await characters.startDraft(seedPrompt)));
}

/** `/character choose <option-id>` */
async function choose(
  characters: CampaignCharacters,
  rest: string[]
): Promise<CharacterActionReply> {
  const selection = rest.join(' ').trim();

  if (!selection) {
    return reply(
      characters.activeDraft()?.currentStepId
        ? 'Usage: /character choose <option-id>'
        : presentUseCaseError({ kind: 'no_active_draft' })
    );
  }

  const result = await characters.choose(selection);

  if (!result.ok) {
    return reply(presentUseCaseError(result.error));
  }

  return {
    text: presentDraftOutcome(result.value),
    addedCharacter: result.value.status === 'completed'
  };
}

/** `/character list` */
async function list(characters: CampaignCharacters): Promise<CharacterActionReply> {
  return reply(presentCharacterList(await characters.list()));
}

/** `/character export` */
async function exportFirst(characters: CampaignCharacters): Promise<CharacterActionReply> {
  const result = await characters.exportFirst();

  return reply(result.ok ? presentCharacterExported(result.value) : presentNoCharacters('export'));
}

/** `/character reload` */
async function reloadFirst(characters: CampaignCharacters): Promise<CharacterActionReply> {
  const result = await characters.reloadFirst();

  return reply(result.ok ? presentCharacterReloaded(result.value) : presentNoCharacters('reload'));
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
