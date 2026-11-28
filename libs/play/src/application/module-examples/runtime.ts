import type { INestApplicationContext } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { TurnRepository } from '@storywarden/audit';
import { CampaignRepository, SessionRepository } from '@storywarden/campaigns';
import {
  CharacterRepository,
  CharacterStateProjectionService,
  createCharacterSchemaValidator,
  EffectStateService,
  RecoveryStateService,
  ResourceStateService,
  type CharacterSchemaValidator
} from '@storywarden/characters';
import type { CampaignContext, SessionContext, SystemModulePin } from '@storywarden/shared/domain';
import { CombatService } from '@storywarden/combat';
import { GameSystemRegistry, type ModuleExample } from '@storywarden/game-systems';
import { campaignContextOf } from '../play-contexts';

/**
 * Opens the application context one example runs in, on a fresh database and the systems root its
 * module is installed under; the harness closes it after the example. Specs pass
 * `inMemoryPlayContexts(systemsRoot)` from play's `testing/`.
 */
export type OpenExampleContext = () => Promise<INestApplicationContext>;

export type ExampleRuntime = {
  /** The example's campaign, which the resource, effect and recovery services take. */
  campaign: CampaignContext;
  /** The example's session, in its turn, which the check commands and the combat service take. */
  session: SessionContext;
  characterSchemaValidator: CharacterSchemaValidator;
  characterRepo: CharacterRepository;
  /** The context's command bus, which dispatches the check commands. */
  commandBus: CommandBus;
  resourceService: ResourceStateService;
  effectService: EffectStateService;
  recoveryService: RecoveryStateService;
  combatService: CombatService;
  /** Closes the runtime's application context and its in-memory database. */
  close(): Promise<void>;
};

/**
 * A runtime for one example: an application context of its own from `openContext`, with a campaign
 * pinned to `pin`, a session, a turn and the example's characters. The module comes from the
 * context's registry, so every service reads the one installed under its systems root; a pin it
 * has no module for fails.
 */
export async function createExampleRuntime(
  pin: SystemModulePin,
  exampleCharacters: ModuleExample['characters'],
  openContext: OpenExampleContext
): Promise<ExampleRuntime> {
  const app = await openContext();

  try {
    const system = app.get(GameSystemRegistry).get(pin);
    const campaigns = app.get<CampaignRepository>(CampaignRepository);
    const sessions = app.get<SessionRepository>(SessionRepository);
    const turns = app.get<TurnRepository>(TurnRepository);
    const characterRepo = app.get<CharacterRepository>(CharacterRepository);
    const projectionService = app.get(CharacterStateProjectionService);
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

    const campaign = campaignContextOf({
      id: campaignId,
      systemModuleId: system.id,
      systemModuleVersion: system.version
    });
    const session: SessionContext = {
      ...campaign,
      sessionId,
      turn: { turnId: turn.id, policyVersionId: 1 }
    };

    // Examples reconcile projection only: no events, no derived-state repair, no rules index.
    for (const character of exampleCharacters) {
      const record = characterRepo.get(character.id);

      if (record) {
        projectionService.reconcileCharacterState(campaign, {
          character: record,
          trigger: 'startup'
        });
      }
    }

    return {
      campaign,
      session,
      characterSchemaValidator,
      characterRepo,
      commandBus: app.get(CommandBus),
      resourceService: app.get(ResourceStateService),
      effectService: app.get(EffectStateService),
      recoveryService: app.get(RecoveryStateService),
      combatService: app.get(CombatService),
      close: () => app.close()
    };
  } catch (error) {
    await app.close();
    throw error;
  }
}
