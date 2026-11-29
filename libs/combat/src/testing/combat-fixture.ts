import { CommandBus, CqrsModule, EventBus, type IEvent, QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { EventLogRepository, TurnRepository } from '@storywarden/audit';
import {
  CharacterEffectExpiry,
  CharacterRepository,
  CombatantRemoval,
  RecoveryStateService
} from '@storywarden/characters';
import {
  charactersSystem,
  CharactersPortsModule,
  seedEncounterEntity,
  StaticAdvancementProviders,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource
} from '@storywarden/characters/testing';
import {
  DatabaseModule,
  DatabaseOptions,
  GameDatabase,
  type GameDb
} from '@storywarden/core/database';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { combatCommandFor } from '../application/commands/combat-command-for';
import { CombatStateRepository } from '../application/ports/combat-state.repository';
import { ProgressionRepository } from '../application/ports/progression.repository';
import { GetCombatStateQuery } from '../application/queries/get-combat-state.query';
import { CombatModule } from '../combat.module';
import type {
  CombatCommand,
  CombatDefinitionsDocument,
  CombatMutationResult
} from '../domain/combat.types';
import type { CombatSnapshotReadModel } from '../domain/read-models/combat-snapshot.read-model';
import { CombatPortsModule } from './combat-ports';
import { combatPin, createCombatDefinitions, StaticCombatSystemSource } from './combat-systems';

/** The port characters injects; nothing in a combat spec removes an encounter entity. */
class NoCombatants extends CombatantRemoval {
  override removeSubjectCombatants(): string[] {
    return [];
  }
}

const openModules: TestingModule[] = [];

/** The encounter entities of the session `openCombat` opens, which specs name as combatants. */
const SESSION_ENTITY_IDS = ['npc_1', 'npc_2', 'wolf_1', 'wolf_2', 'ogre_1'];

/**
 * `CombatModule` on a fresh in-memory database, with the buses of `CqrsModule`: a campaign pinned
 * to `combatPin` whose one character is `pc_1`, a session with a turn in progress and the
 * encounter entities `npc_1`, `npc_2`, `wolf_1`, `wolf_2` and `ogre_1`, which a combatant may name
 * as its subject, and the given combat definitions (`createCombatDefinitions()` by default). The characters' effect expiry and
 * recovery are spied on and return empty results, so a spec sees what combat asks of them without
 * the definitions they would need. `closeCombat` closes the module.
 */
export async function openCombat(input: { definitions?: CombatDefinitionsDocument } = {}) {
  const moduleRef = await Test.createTestingModule({
    imports: [
      CqrsModule.forRoot(),
      DatabaseModule.forRootAsync({ useFactory: () => new DatabaseOptions(':memory:') }),
      CharactersPortsModule.forSpec({
        systems: new StaticCharactersSystemSource(charactersSystem()),
        advancementProviders: new StaticAdvancementProviders(),
        rulesLookups: new StaticCharacterRulesLookups(),
        combatantRemoval: new NoCombatants()
      }),
      CombatPortsModule.forSpec({
        systems: new StaticCombatSystemSource({
          cadence: { definitions: input.definitions ?? createCombatDefinitions() }
        })
      }),
      CombatModule
    ]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the handlers when the application bootstraps.
  await moduleRef.init();

  const db: GameDb = moduleRef.get<GameDatabase>(GameDatabase).connection;
  const campaignId = seedCampaign(db, {
    name: 'Ashfall',
    systemModuleId: combatPin.systemModuleId,
    systemModuleVersion: combatPin.systemModuleVersion
  });
  const sessionId = seedSession(db, { campaignId, title: 'Session 1' });
  const turn = moduleRef.get<TurnRepository>(TurnRepository).start({
    sessionId,
    policyVersionId: 1
  });
  const session: SessionContext = {
    campaignId,
    system: combatPin,
    sessionId,
    turn: { turnId: turn.id, policyVersionId: 1 }
  };

  moduleRef.get<CharacterRepository>(CharacterRepository).upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: combatPin.systemModuleId,
    systemModuleVersion: combatPin.systemModuleVersion,
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {}
  });

  for (const id of SESSION_ENTITY_IDS) {
    seedEncounterEntity(db, { sessionId, id });
  }

  const characterEffectExpiry = moduleRef.get(CharacterEffectExpiry);
  const effectService = {
    evaluateEffectExpiry: vi
      .spyOn(characterEffectExpiry, 'evaluateEffectExpiry')
      .mockReturnValue({ expiringEffectIds: [], durationUpdates: [] }),
    expireEffects: vi.spyOn(characterEffectExpiry, 'expireEffects').mockReturnValue({
      expiredEffectIds: [],
      durationUpdates: [],
      reasonCode: 'cadence_progressed'
    })
  };
  const recoveryService = {
    applyRecovery: vi.spyOn(moduleRef.get(RecoveryStateService), 'applyRecovery').mockReturnValue({
      subject: { kind: 'character', id: 'pc_1' },
      recoveryId: 'breather',
      reasonCode: 'rest_completed',
      resourceChanges: [],
      effectChanges: []
    })
  };
  const commandBus = moduleRef.get(CommandBus);
  const queryBus = moduleRef.get(QueryBus);
  const published: IEvent[] = [];

  moduleRef.get(EventBus).subscribe((event) => {
    published.push(event);
  });

  return {
    moduleRef,
    db,
    commandBus,
    queryBus,
    /** Runs a combat command, given as data, in `session` through the command bus. */
    execute: (
      commandSession: SessionContext,
      command: CombatCommand
    ): Promise<CombatMutationResult> =>
      commandBus.execute(combatCommandFor(commandSession, command)),
    /** The session's combat snapshot, through the query bus. */
    getCombatState: (querySession: SessionContext): Promise<CombatSnapshotReadModel> =>
      queryBus.execute(new GetCombatStateQuery(querySession)),
    session,
    sessionId,
    progression: moduleRef.get<ProgressionRepository>(ProgressionRepository),
    combatState: moduleRef.get<CombatStateRepository>(CombatStateRepository),
    eventLog: moduleRef.get<EventLogRepository>(EventLogRepository),
    effectService,
    recoveryService,
    /** Every event the handlers published, in order. */
    published
  };
}

/** Closes every module `openCombat` opened, with its database; specs call it after each test. */
export async function closeCombat(): Promise<void> {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
}
