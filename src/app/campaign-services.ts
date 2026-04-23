import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { createCharacterStateProjectionService } from '../character-state/projection-service.js';
import { createCharacterCreationService } from '../characters/creation-service.js';
import { createCharacterService } from '../characters/service.js';
import { createDatabase, runMigrations } from '../db/database.js';
import { createCampaignRepository } from '../db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../db/repositories/character-repository.js';
import { createRuntimeSubjectEffectRepository } from '../db/repositories/runtime-subject-effect-repository.js';
import { createRuntimeSubjectResourceRepository } from '../db/repositories/runtime-subject-resource-repository.js';
import { loadSystemModule } from '../modules/module-loader.js';
import { resolveContainedPath } from '../modules/module-root.js';

const SYSTEMS_ROOT = fileURLToPath(new URL('../../systems/', import.meta.url));

type CharacterSuggestion = {
  narrative?: Record<string, unknown>;
  stepPrompt?: string;
  suggestedStepId?: string;
};

export function createCampaignServices(input: {
  dataDir: string;
  campaignId: string;
  generateCharacterSuggestion?: (input: { seedPrompt: string }) => Promise<CharacterSuggestion>;
}) {
  const db = createDatabase(path.join(input.dataDir, 'codex-dm.sqlite'));

  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const runtimeSubjectResources = createRuntimeSubjectResourceRepository(db);
  const runtimeSubjectEffects = createRuntimeSubjectEffectRepository(db);
  const campaign = campaigns.get(input.campaignId);

  if (!campaign) {
    throw new Error(`Missing campaign: ${input.campaignId}`);
  }

  const system = loadSystemModule(
    pathToFileURL(
      resolveContainedPath(SYSTEMS_ROOT, campaign.systemModuleId, campaign.systemModuleVersion)
    )
  );
  const transaction = <T>(work: () => T) => db.transaction(work)();
  const projectionService = createCharacterStateProjectionService({
    resourceRepo: runtimeSubjectResources,
    effectRepo: runtimeSubjectEffects,
    resources: system.resources,
    effects: system.effects
  });
  const characterService = createCharacterService({
    dataDir: input.dataDir,
    repo: characters,
    transaction,
    projectionService,
    system
  });
  const creationService = createCharacterCreationService({
    system,
    suggest: input.generateCharacterSuggestion ?? (async () => ({}))
  });
  const isScopedCharacter = (characterId: string) => {
    const character = characters.get(characterId);

    return (
      !!character &&
      character.kind === 'player' &&
      character.campaignId === input.campaignId &&
      character.systemModuleId === campaign.systemModuleId &&
      character.systemModuleVersion === campaign.systemModuleVersion
    );
  };

  return {
    campaign,
    characterService,
    creationService,
    listPlayableCharacters() {
      return characters
        .listSummaries(input.campaignId)
        .filter((summary) => isScopedCharacter(summary.id));
    }
  };
}

export type CampaignServices = ReturnType<typeof createCampaignServices>;
