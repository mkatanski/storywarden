import type { CampaignRuntime } from '../../../runtime/index.js';
import { appendCharacterStateReconciledEvent } from '../../../tools/support/runtime-events.js';
import type { LiveCommandHandler, SessionInputResult } from '../types.js';
import {
  chooseCharacterDraftOption,
  startCharacterDraft,
  type CharacterDraftCommandDeps
} from './character-draft.js';
import { commitCharacterReconciliation } from './character-persistence.js';

export type CharacterCommandDeps = CharacterDraftCommandDeps & {
  characterScope: CampaignRuntime['characterScope'];
};

type CharacterAction = (
  deps: CharacterCommandDeps,
  rest: string[]
) => SessionInputResult | Promise<SessionInputResult>;

const CHARACTER_USAGE = 'Usage: /character <list|import|create|choose|export|reload>';

function getFirstRuntimeCharacterId(deps: CharacterCommandDeps) {
  return deps.characterScope.list()[0]?.id ?? null;
}

function getCharacterDisplayName(deps: CharacterCommandDeps, characterId: string) {
  return (
    deps.characterScope.listSummaries().find((summary) => summary.id === characterId)
      ?.displayName ?? characterId
  );
}

/** `/character list`: one line per character in the campaign scope. */
function listCharacters(deps: CharacterCommandDeps): SessionInputResult {
  const charactersInCampaign = deps.characterScope.listSummaries();

  return {
    output:
      charactersInCampaign.length === 0
        ? 'No characters in campaign.'
        : charactersInCampaign
            .map((entry) => `${entry.displayName}: ${entry.summary.join(' | ')}`)
            .join('\n')
  };
}

/** `/character import <template-id>`: imports a system starter template into the campaign. */
function importCharacter(deps: CharacterCommandDeps, rest: string[]): SessionInputResult {
  const { campaignId, sessionId, eventLog, toolContext, characterService } = deps;
  const templateId = rest.join(' ').trim();

  if (!templateId) {
    return { output: 'Usage: /character import <template-id>' };
  }

  const { characterId } = commitCharacterReconciliation(
    deps.transaction,
    () =>
      characterService.importLibraryCharacter({
        campaignId,
        templateId
      }),
    ({ characterId, reconciliation }) => {
      eventLog.append(sessionId, 'character_imported', { characterId, templateId });
      appendCharacterStateReconciledEvent(toolContext, {
        characterId,
        reconciliation
      });
    }
  );

  return { output: `Character imported: ${characterId}` };
}

/** `/character export`: writes the first campaign character to its YAML file. */
function exportFirstCharacter(deps: CharacterCommandDeps): SessionInputResult {
  const { campaignId, sessionId, eventLog, characterService } = deps;
  const firstRuntimeCharacterId = getFirstRuntimeCharacterId(deps);

  if (!firstRuntimeCharacterId) {
    return { output: 'No characters to export.' };
  }

  const result = characterService.exportCharacter({
    campaignId,
    characterId: firstRuntimeCharacterId
  });
  eventLog.append(sessionId, 'character_exported', {
    characterId: firstRuntimeCharacterId,
    filePath: result.filePath
  });

  return { output: `Character exported: ${result.filePath}` };
}

/** `/character reload`: reloads the first campaign character from its YAML file. */
function reloadFirstCharacter(deps: CharacterCommandDeps): SessionInputResult {
  const { campaignId, sessionId, eventLog, toolContext, characterService } = deps;
  const firstRuntimeCharacterId = getFirstRuntimeCharacterId(deps);

  if (!firstRuntimeCharacterId) {
    return { output: 'No characters to reload.' };
  }

  commitCharacterReconciliation(
    deps.transaction,
    () => ({
      characterId: firstRuntimeCharacterId,
      ...characterService.reloadCharacter({
        campaignId,
        characterId: firstRuntimeCharacterId
      })
    }),
    ({ characterId, reconciliation }) => {
      eventLog.append(sessionId, 'character_reloaded', {
        characterId
      });
      appendCharacterStateReconciledEvent(toolContext, {
        characterId,
        reconciliation
      });
    }
  );

  return {
    output: `Character reloaded: ${getCharacterDisplayName(deps, firstRuntimeCharacterId)}`
  };
}

const characterActions: ReadonlyMap<string, CharacterAction> = new Map<string, CharacterAction>([
  ['list', listCharacters],
  ['import', importCharacter],
  ['create', startCharacterDraft],
  ['choose', chooseCharacterDraftOption],
  ['export', exportFirstCharacter],
  ['reload', reloadFirstCharacter]
]);

/** `/character <action> ...`: dispatches to the action handler, or prints the usage. */
export function createCharacterCommandHandler(deps: CharacterCommandDeps): LiveCommandHandler {
  return (args) => {
    const [action, ...rest] = args;
    const handleAction = characterActions.get(action);

    return handleAction ? handleAction(deps, rest) : { output: CHARACTER_USAGE };
  };
}
