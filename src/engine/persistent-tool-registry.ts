import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDatabase, runMigrations } from '../db/database.js';
import { createCharacterRepository } from '../db/repositories/character-repository.js';
import { createSessionRepository } from '../db/repositories/session-repository.js';
import { createCharacterService } from '../characters/service.js';
import { createCheckpointService } from './checkpoints.js';
import { createToolRegistry } from './tool-registry.js';
import { createEventLog } from '../memory/event-log.js';
import { loadSystemModule } from '../modules/module-loader.js';
import { resolveContainedPath } from '../modules/module-root.js';
import { createResolutionService } from '../resolution/service.js';
import type { ResolutionResult } from '../resolution/types.js';
import { createRulesPackFromModule } from '../rules/rules-pack.js';
import { createRulesService } from '../rules/rules-service.js';
import {
  buildCheckpointSnapshot,
  coerceSceneState,
  DEFAULT_SCENE_STATE
} from '../session/support.js';

type PersistentToolRegistryOptions = {
  campaignId: string;
  dataFile: string;
  systemsRoot: string;
  systemId: string;
  systemVersion: string;
  sessionId: string;
};

function toDirectoryUrl(dir: string) {
  const url = pathToFileURL(dir);
  return url.href.endsWith('/') ? url : new URL(`${url.href}/`);
}

function resolutionEventVisibility(result: ResolutionResult) {
  return result.rollVisibility === 'hidden' || result.target.visibility === 'hidden'
    ? 'gm_hidden'
    : 'public';
}

export function createPersistentToolRegistry(options: PersistentToolRegistryOptions) {
  const db = createDatabase(options.dataFile);

  runMigrations(db);

  const characters = createCharacterRepository(db);
  const sessions = createSessionRepository(db);
  const checkpointService = createCheckpointService(db);
  const eventLog = createEventLog(db);
  const rules = createRulesService(db);
  const system = loadSystemModule(
    toDirectoryUrl(
      resolveContainedPath(options.systemsRoot, options.systemId, options.systemVersion)
    )
  );
  const characterService = createCharacterService({
    dataDir: path.dirname(options.dataFile),
    repo: characters,
    system
  });
  const getScopedResolutionCharacter = (id: string) => {
    const character = characters.get(id);

    if (
      !character ||
      character.campaignId !== options.campaignId ||
      character.systemModuleId !== options.systemId ||
      character.systemModuleVersion !== options.systemVersion
    ) {
      return null;
    }

    return character;
  };
  const resolutionService = createResolutionService({
    profiles: system.resolution?.profiles ?? [],
    getCharacter: getScopedResolutionCharacter
  });
  const rulesPack = createRulesPackFromModule(system);
  const rulesPackId = rulesPack.id;

  rules.indexPack(rulesPack);

  return createToolRegistry({
    lookupRule: async (query) => {
      const hits = rules.search(query, { packId: rulesPackId }).slice(0, 5);

      eventLog.append(options.sessionId, 'rules_lookup', { query });

      return hits;
    },
    loadScene: async () => sessions.getSceneState(options.sessionId) ?? DEFAULT_SCENE_STATE,
    saveScene: async (input) => {
      const current = sessions.getSceneState(options.sessionId) ?? DEFAULT_SCENE_STATE;
      const next = coerceSceneState(input as Record<string, unknown>, current);

      sessions.setSceneState(options.sessionId, next);
      eventLog.append(options.sessionId, 'scene_updated', next);

      return { ok: true, scene: next };
    },
    saveCheckpoint: async (label) => {
      const session = sessions.get(options.sessionId);

      if (!session) {
        throw new Error(`Missing session: ${options.sessionId}`);
      }

      const scene = sessions.getSceneState(options.sessionId) ?? DEFAULT_SCENE_STATE;
      const snapshot = buildCheckpointSnapshot({
        campaignId: session.campaignId,
        recap: session.recap,
        scene,
        sessionId: options.sessionId,
        sessions: {
          ...sessions,
          listCharacterSummaries: (campaignId: string) =>
            characters.listSummaries(campaignId)
        },
        events: eventLog
      });
      const checkpointId = checkpointService.save(label, snapshot);

      eventLog.append(options.sessionId, 'checkpoint_saved', {
        checkpointId,
        label
      });

      return checkpointId;
    },
    loadCheckpoint: async (checkpointId) => checkpointService.load(checkpointId),
    listCharacters: async () => characters.listSummaries(options.campaignId),
    exportCharacter: async ({ characterId }) =>
      characterService.exportCharacter({
        campaignId: options.campaignId,
        characterId
      }),
    reloadCharacter: async ({ characterId }) => {
      characterService.reloadCharacter({
        campaignId: options.campaignId,
        characterId
      });
      return { ok: true as const };
    },
    resolveCheck: async (input) => {
      const result = resolutionService.resolveCheck(input);
      eventLog.append(
        options.sessionId,
        'resolution_resolved',
        result,
        resolutionEventVisibility(result)
      );
      return result;
    },
    resolveSave: async (input) => {
      const result = resolutionService.resolveSave(input);
      eventLog.append(
        options.sessionId,
        'resolution_resolved',
        result,
        resolutionEventVisibility(result)
      );
      return result;
    },
    resolveAttack: async (input) => {
      const result = resolutionService.resolveAttack(input);
      eventLog.append(
        options.sessionId,
        'resolution_resolved',
        result,
        resolutionEventVisibility(result)
      );
      return result;
    },
    resolveContest: async (input) => {
      const result = resolutionService.resolveContest(input);
      eventLog.append(
        options.sessionId,
        'resolution_resolved',
        result,
        resolutionEventVisibility(result)
      );
      return result;
    }
  });
}
