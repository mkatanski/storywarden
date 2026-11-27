import type { CampaignCharacters } from '../../api/handles.js';
import type { LiveCommandHandler, SessionInputResult } from '../types.js';

export type CharacterCommandDeps = { characters: CampaignCharacters };

type CharacterAction = (
  characters: CampaignCharacters,
  rest: string[]
) => SessionInputResult | Promise<SessionInputResult>;

const CHARACTER_USAGE = 'Usage: /character <list|import|create|choose|export|reload>';

/** `/character list`: one line per character in the campaign scope. */
function listCharacters(characters: CampaignCharacters): SessionInputResult {
  const entries = characters.list();

  return {
    output:
      entries.length === 0
        ? 'No characters in campaign.'
        : entries.map((entry) => `${entry.displayName}: ${entry.summary.join(' | ')}`).join('\n')
  };
}

/** `/character import <template-id>`: imports a system starter template into the campaign. */
function importCharacter(characters: CampaignCharacters, rest: string[]): SessionInputResult {
  const templateId = rest.join(' ').trim();

  if (!templateId) {
    return { output: 'Usage: /character import <template-id>' };
  }

  return { output: `Character imported: ${characters.importTemplate(templateId).characterId}` };
}

/** `/character create <prompt>`: starts a prompt-assisted creation draft. */
async function startDraft(
  characters: CampaignCharacters,
  rest: string[]
): Promise<SessionInputResult> {
  const seedPrompt = rest.join(' ').trim();

  if (!seedPrompt) {
    return { output: 'Usage: /character create <prompt>' };
  }

  const draft = await characters.startDraft(seedPrompt);

  return { output: draft.nextPrompt ?? 'Character draft started.' };
}

/** `/character choose <option-id>`: applies an option or free value to the active draft. */
async function chooseOption(
  characters: CampaignCharacters,
  rest: string[]
): Promise<SessionInputResult> {
  const selection = rest.join(' ').trim();

  if (!selection) {
    return {
      output: characters.activeDraft()?.currentStepId
        ? 'Usage: /character choose <option-id>'
        : 'No active character draft.'
    };
  }

  const result = await characters.choose(selection);

  if (!result.ok) {
    return { output: 'No active character draft.' };
  }

  return {
    output:
      result.value.status === 'completed'
        ? `Character draft completed: ${result.value.characterId}`
        : (result.value.draft.nextPrompt ?? 'Character draft completed.')
  };
}

/** `/character export`: writes the first campaign character to its YAML file. */
function exportFirst(characters: CampaignCharacters): SessionInputResult {
  const result = characters.exportFirst();

  return {
    output: result.ok ? `Character exported: ${result.value.filePath}` : 'No characters to export.'
  };
}

/** `/character reload`: reloads the first campaign character from its YAML file. */
function reloadFirst(characters: CampaignCharacters): SessionInputResult {
  const result = characters.reloadFirst();

  return {
    output: result.ok
      ? `Character reloaded: ${result.value.displayName}`
      : 'No characters to reload.'
  };
}

const characterActions: ReadonlyMap<string, CharacterAction> = new Map<string, CharacterAction>([
  ['list', listCharacters],
  ['import', importCharacter],
  ['create', startDraft],
  ['choose', chooseOption],
  ['export', exportFirst],
  ['reload', reloadFirst]
]);

/** Transitional `/character <action> ...` adapter over the session's characters, or the usage. */
export function createCharacterCommandHandler({
  characters
}: CharacterCommandDeps): LiveCommandHandler {
  return (args) => {
    const [action, ...rest] = args;
    const handleAction = characterActions.get(action);

    return handleAction ? handleAction(characters, rest) : { output: CHARACTER_USAGE };
  };
}
