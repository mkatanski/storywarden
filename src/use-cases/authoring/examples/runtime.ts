import type { GameDb } from '#infra/db/database.js';
import {
  type AdvancementDerivedStateProviderRegistry,
  type CharacterRepository,
  type CharacterSchemaValidator,
  createCharacterSchemaValidator,
  type EffectStateService,
  type RecoveryStateService,
  type ResourceStateService
} from '#domains/actors/index.js';
import type { CadenceService } from '#domains/cadence/index.js';
import { createCampaignRuntime, createSessionRuntime, openStorage } from '#composition/index.js';
import type { LoadedSystemModule } from '#domains/game-system/index.js';
import type { ResolutionService } from '#domains/resolution/index.js';
import { saveSessionCheckpoint } from '../../live-session/checkpoint-saving.js';
import type { ModuleExample } from './schemas.js';

export type ExampleRuntime = {
  db: GameDb;
  characterSchemaValidator: CharacterSchemaValidator;
  characterRepo: CharacterRepository;
  resolutionService: ResolutionService;
  resourceService: ResourceStateService;
  effectService: EffectStateService;
  recoveryService: RecoveryStateService;
  cadenceService: CadenceService;
};

export function closeExampleDatabase(db: GameDb | undefined) {
  db?.close();
}

export function createExampleRuntime(
  system: LoadedSystemModule,
  characters: ModuleExample['characters'],
  advancementProviders: AdvancementDerivedStateProviderRegistry
): ExampleRuntime {
  const storage = openStorage(':memory:');

  try {
    const { campaigns, sessions } = storage.campaign;
    const { turns } = storage.audit;
    const characterRepo = storage.actors.characters;
    const campaignId = campaigns.create({
      name: 'Module Example Campaign',
      playMode: 'solo',
      systemModuleId: system.id,
      systemModuleVersion: system.version
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Module Example Session'
    });
    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });
    const characterSchemaValidator = createCharacterSchemaValidator(system.character.schemaPath);

    for (const character of characters) {
      const moduleSheet = characterSchemaValidator.validate(character.moduleSheet);

      characterRepo.upsert({
        id: character.id,
        campaignId,
        systemModuleId: system.id,
        systemModuleVersion: system.version,
        kind: character.role === 'opponent' ? 'npc' : 'player',
        sheetVersion: 1,
        moduleSheet,
        // Examples may seed derivedCache because today's runtime already depends on it.
        derivedCache: character.derivedCache
      });
    }

    const campaignRuntime = createCampaignRuntime(storage, {
      campaign: {
        id: campaignId,
        systemModuleId: system.id,
        systemModuleVersion: system.version
      },
      system,
      advancementProviders
    });
    const { cadenceService } = createSessionRuntime(campaignRuntime, {
      sessionId,
      getEventMetadata: () => ({
        turnId: turn.id,
        policyVersionId: 1
      }),
      turnContextAvailable: true,
      saveCheckpoint: (label) => saveSessionCheckpoint(campaignRuntime, sessionId, label)
    }).cadence;
    const { actors, resolution } = campaignRuntime;

    // Examples reconcile projection only: no events, no derived-state repair, no rules index.
    for (const character of characters) {
      const record = characterRepo.get(character.id);

      if (record) {
        actors.projectionService.reconcileCharacterState({
          character: record,
          trigger: 'startup'
        });
      }
    }

    return {
      db: storage.db,
      characterSchemaValidator,
      characterRepo,
      resolutionService: resolution.resolutionService,
      resourceService: actors.resourceStateService,
      effectService: actors.effectStateService,
      recoveryService: actors.recoveryService,
      cadenceService
    };
  } catch (error) {
    closeExampleDatabase(storage.db);
    throw error;
  }
}
