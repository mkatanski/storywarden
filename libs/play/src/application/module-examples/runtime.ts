import type { GameDb } from '@storywarden/core/database';
import {
  type AdvancementDerivedStateProviderRegistry,
  type CharacterRepository,
  type CharacterSchemaValidator,
  createCharacterSchemaValidator,
  type EffectStateService,
  type RecoveryStateService,
  type ResourceStateService
} from '@storywarden/characters';
import type { CadenceService } from '@storywarden/combat';
import type { LoadedSystemModule, ModuleExample } from '@storywarden/game-systems';
import type { ResolutionService } from '@storywarden/checks';
import { saveSessionCheckpoint } from '../live-session/checkpoint-saving';
import { AppScope, CampaignScope, SessionScope } from '../scopes';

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
  const appScope = AppScope.open(':memory:');

  try {
    const { campaigns, sessions } = appScope.campaign;
    const { turns } = appScope.audit;
    const characterRepo = appScope.actors.characters;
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

    const campaignScope = new CampaignScope(appScope, {
      campaign: {
        id: campaignId,
        systemModuleId: system.id,
        systemModuleVersion: system.version
      },
      system,
      advancementProviders
    });
    const { cadenceService } = new SessionScope(campaignScope, {
      sessionId,
      getEventMetadata: () => ({
        turnId: turn.id,
        policyVersionId: 1
      }),
      turnContextAvailable: true,
      saveCheckpoint: (label) => saveSessionCheckpoint(campaignScope, sessionId, label)
    }).cadence;
    const { actors, resolution } = campaignScope;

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
      db: appScope.db,
      characterSchemaValidator,
      characterRepo,
      resolutionService: resolution.resolutionService,
      resourceService: actors.resourceStateService,
      effectService: actors.effectStateService,
      recoveryService: actors.recoveryService,
      cadenceService
    };
  } catch (error) {
    appScope.close();
    throw error;
  }
}
