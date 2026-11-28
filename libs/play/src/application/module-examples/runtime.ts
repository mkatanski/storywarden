import {
  type CharacterRepository,
  type CharacterSchemaValidator,
  createCharacterSchemaValidator,
  type EffectStateService,
  type RecoveryStateService,
  type ResourceStateService
} from '@storywarden/characters';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { CadenceService } from '@storywarden/combat';
import type { LoadedSystemModule, ModuleExample } from '@storywarden/game-systems';
import type { ResolutionService } from '@storywarden/checks';
import { createPlayApplication } from '../../play-application';
import { saveSessionCheckpoint } from '../live-session/checkpoint-saving';
import { AppScope, CampaignScope, SessionScope } from '../scopes';

export type ExampleRuntime = {
  /** The example's campaign, which the resource, effect and recovery services take. */
  campaign: CampaignContext;
  characterSchemaValidator: CharacterSchemaValidator;
  characterRepo: CharacterRepository;
  resolutionService: ResolutionService;
  resourceService: ResourceStateService;
  effectService: EffectStateService;
  recoveryService: RecoveryStateService;
  cadenceService: CadenceService;
  /** Closes the runtime's application context and its in-memory database. */
  close(): Promise<void>;
};

/**
 * A runtime for one example: an application context of its own on a fresh in-memory database and
 * `systemsRoot`, with a campaign pinned to `system`, a session, a turn and the example's
 * characters. The character services read the campaign's definitions from the context's registry
 * by its pin, so `system` must be the module installed under `systemsRoot` with its id and
 * version.
 */
export async function createExampleRuntime(
  system: LoadedSystemModule,
  exampleCharacters: ModuleExample['characters'],
  systemsRoot: string
): Promise<ExampleRuntime> {
  const app = await createPlayApplication({ env: {}, dataFile: ':memory:', systemsRoot });

  try {
    const appScope = AppScope.fromContext(app);
    const { campaigns, sessions } = appScope.campaign;
    const { turns, characters } = appScope;
    const characterRepo = characters.characters;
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

    for (const character of exampleCharacters) {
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
      system
    });
    const campaign = campaignScope.campaignContext;
    const { cadenceService } = new SessionScope(campaignScope, {
      sessionId,
      getEventMetadata: () => ({
        turnId: turn.id,
        policyVersionId: 1
      }),
      turnContextAvailable: true,
      saveCheckpoint: (label) => saveSessionCheckpoint(campaignScope, sessionId, label)
    }).cadence;
    const { resolution } = campaignScope;

    // Examples reconcile projection only: no events, no derived-state repair, no rules index.
    for (const character of exampleCharacters) {
      const record = characterRepo.get(character.id);

      if (record) {
        characters.projectionService.reconcileCharacterState(campaign, {
          character: record,
          trigger: 'startup'
        });
      }
    }

    return {
      campaign,
      characterSchemaValidator,
      characterRepo,
      resolutionService: resolution.resolutionService,
      resourceService: characters.resourceStateService,
      effectService: characters.effectStateService,
      recoveryService: characters.recoveryService,
      cadenceService,
      close: () => app.close()
    };
  } catch (error) {
    await app.close();
    throw error;
  }
}
