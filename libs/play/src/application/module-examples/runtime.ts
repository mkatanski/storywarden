import type { INestApplicationContext } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { StartTurnCommand } from '@storywarden/audit';
import { CampaignRepository, SessionRepository } from '@storywarden/campaigns';
import {
  CharacterRepository,
  CharacterStateProjectionService,
  createCharacterSchemaValidator,
  type CharacterSchemaValidator
} from '@storywarden/characters';
import type { SessionContext, SystemModulePin } from '@storywarden/shared/domain';
import { GameSystemRegistry, type ModuleExample } from '@storywarden/game-systems';
import { campaignContextOf } from '../play-contexts';
import { exampleDiceSeeds } from './example-dice-seeds';

/**
 * Opens the application context one example runs in, on a fresh database and the systems root its
 * module is installed under, with rolls that draw `diceSeeds` in order: the seeds the example
 * names, which no request carries. The harness closes it after the example. Specs pass
 * `inMemoryPlayContexts(systemsRoot)` from play's `testing/`.
 */
export type OpenExampleContext = (diceSeeds: readonly number[]) => Promise<INestApplicationContext>;

export type ExampleRuntime = {
  /** The example's session, in its turn, which the commands take. */
  session: SessionContext;
  characterSchemaValidator: CharacterSchemaValidator;
  characterRepo: CharacterRepository;
  /**
   * The context's command bus, which dispatches the check, combat, resource, effect and recovery
   * commands.
   */
  commandBus: CommandBus;
  /** Closes the runtime's application context and its in-memory database. */
  close(): Promise<void>;
};

/**
 * A runtime for one example: an application context of its own from `openContext`, whose rolls
 * draw the seeds the example names, with a campaign pinned to `pin`, a session, a turn and the
 * example's characters. The module comes from the context's registry, so every service reads the
 * one installed under its systems root; a pin it has no module for fails.
 */
export async function createExampleRuntime(
  pin: SystemModulePin,
  example: ModuleExample,
  openContext: OpenExampleContext
): Promise<ExampleRuntime> {
  const app = await openContext(exampleDiceSeeds(example));

  try {
    const system = app.get(GameSystemRegistry).get(pin);
    const campaigns = app.get<CampaignRepository>(CampaignRepository);
    const sessions = app.get<SessionRepository>(SessionRepository);
    const commandBus = app.get(CommandBus);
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
    const campaign = campaignContextOf({
      id: campaignId,
      systemModuleId: system.id,
      systemModuleVersion: system.version
    });
    const turn = await commandBus.execute(new StartTurnCommand({ ...campaign, sessionId }, 1));
    const session: SessionContext = {
      ...campaign,
      sessionId,
      turn: { turnId: turn.id, policyVersionId: 1 }
    };
    const characterSchemaValidator = createCharacterSchemaValidator(system.character.schemaPath);

    for (const character of example.characters) {
      const moduleSheet = characterSchemaValidator.validate(character.moduleSheet);

      characterRepo.upsert({
        id: character.id,
        campaignId,
        systemModuleId: system.id,
        systemModuleVersion: system.version,
        kind: character.role === 'opponent' ? 'npc' : 'player',
        sheetVersion: 1,
        moduleSheet,
        // Examples may seed derivedCache, because check terms that read `derived_cache` need it.
        derivedCache: character.derivedCache
      });
    }

    // Examples reconcile projection only: no events, no derived-state repair, no rules index.
    for (const character of example.characters) {
      const record = characterRepo.get(character.id);

      if (record) {
        projectionService.reconcileCharacterState(campaign, {
          character: record,
          trigger: 'startup'
        });
      }
    }

    return {
      session,
      characterSchemaValidator,
      characterRepo,
      commandBus,
      close: () => app.close()
    };
  } catch (error) {
    await app.close();
    throw error;
  }
}
