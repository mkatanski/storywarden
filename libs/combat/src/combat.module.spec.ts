import { Injectable } from '@nestjs/common';
import { CommandBus, CqrsModule, QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { DatabaseModule, DatabaseOptions, GameDatabase } from '@storywarden/core/database';
import { createToolRegistry } from '@storywarden/core/mcp';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import { EventLogRepository, TurnRepository } from '@storywarden/audit';
import { CharacterRepository, CombatantRemoval, SessionEncounters } from '@storywarden/characters';
import {
  charactersSystem,
  CharactersPortsModule,
  seedEncounterEntity,
  StaticAdvancementProviders,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource
} from '@storywarden/characters/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { CombatModule } from './combat.module';
import { StartCombatCommand } from './application/commands/start-combat.command';
import { CombatantRemover } from './application/combatant-remover';
import { CombatSessionEncounters } from './application/combat-session-encounters';
import { GetCombatStateQuery } from './application/queries/get-combat-state.query';
import { CombatTools } from './presenters/mcp/combat.tools';
import { CombatPortsModule } from './testing/combat-ports';
import {
  combatPin,
  createCombatDefinitions,
  StaticCombatSystemSource
} from './testing/combat-systems';

/**
 * A provider outside `CombatModule` that injects every provider the module exports.
 * `moduleRef.get` finds a provider the module does not export too, so only an importer proves the
 * exports: a missing one fails the compile with "Nest can't resolve dependencies".
 */
@Injectable()
class CombatConsumer {
  constructor(
    readonly combatantRemover: CombatantRemover,
    readonly sessionEncounters: CombatSessionEncounters,
    readonly combatTools: CombatTools
  ) {}
}

/** The port `CharactersModule` injects; the application binds it to `CombatantRemover`. */
class NoCombatants extends CombatantRemoval {
  override removeSubjectCombatants(): string[] {
    return [];
  }
}

const openModules: TestingModule[] = [];

async function compileCombatModule() {
  const moduleRef = await Test.createTestingModule({
    imports: [
      // The root module's buses: the handlers of the imported `CharactersModule` register on them,
      // and the rules tools of the imported `RulesModule` inject them.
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
          cadence: { definitions: createCombatDefinitions() }
        })
      }),
      CombatModule
    ],
    providers: [CombatConsumer]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the module's handlers when the application bootstraps.
  await moduleRef.init();
  return moduleRef;
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
});

describe('CombatModule', () => {
  it("exports the combatant remover and the session encounters, which serve characters' ports", async () => {
    const { combatantRemover, sessionEncounters } = (await compileCombatModule()).get(
      CombatConsumer
    );

    expect(combatantRemover).toBeInstanceOf(CombatantRemover);
    expect(combatantRemover).toBeInstanceOf(CombatantRemoval);
    expect(sessionEncounters).toBeInstanceOf(SessionEncounters);
  });

  it('runs combat in the session of each call, and takes a combatant out through the remover', async () => {
    const moduleRef = await compileCombatModule();
    const db = moduleRef.get<GameDatabase>(GameDatabase).connection;
    const { combatantRemover } = moduleRef.get(CombatConsumer);
    const campaignId = seedCampaign(db);
    const sessionId = seedSession(db, { campaignId });
    const turn = moduleRef
      .get<TurnRepository>(TurnRepository)
      .start({ sessionId, policyVersionId: 1 });
    const session: SessionContext = {
      campaignId,
      system: combatPin,
      sessionId,
      turn: { turnId: turn.id, policyVersionId: 1 }
    };

    // The combatants' subjects: a character of the campaign and an entity of the session.
    moduleRef.get<CharacterRepository>(CharacterRepository).upsert({
      id: 'pc_1',
      campaignId,
      systemModuleId: combatPin.systemModuleId,
      systemModuleVersion: combatPin.systemModuleVersion,
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {}
    });
    seedEncounterEntity(db, { sessionId, id: 'wolf_1' });

    await moduleRef.get(CommandBus).execute(
      new StartCombatCommand(session, {
        encounterId: 'enc_1',
        counterKey: 'round',
        combatants: [
          { combatantId: 'pc_1', displayName: 'Nim', subject: { kind: 'character', id: 'pc_1' } },
          {
            combatantId: 'wolf_1',
            displayName: 'Wolf',
            subject: { kind: 'encounter_entity', id: 'wolf_1' }
          }
        ],
        initiativeOrder: [
          { combatantId: 'pc_1', rank: 1 },
          { combatantId: 'wolf_1', rank: 2 }
        ],
        activeCombatantId: 'pc_1'
      })
    );
    const removed = combatantRemover.removeSubjectCombatants(session, session.turn, 'enc_1', {
      kind: 'encounter_entity',
      id: 'wolf_1'
    });

    expect(removed).toEqual(['wolf_1']);
    expect(
      (await moduleRef.get(QueryBus).execute(new GetCombatStateQuery(session))).activeEncounter
    ).toMatchObject({
      encounterId: 'enc_1',
      activeCombatantId: 'pc_1',
      primaryCounter: { counterKey: 'round', value: 1 },
      combatants: [expect.objectContaining({ combatantId: 'pc_1' })]
    });
    expect(moduleRef.get<EventLogRepository>(EventLogRepository).listRecent(sessionId)).toEqual([
      expect.objectContaining({
        kind: 'progression_committed',
        turnId: turn.id,
        policyVersionId: 1
      })
    ]);
  });

  it("reads the definitions of the session's pin at each call", async () => {
    const queryBus = (await compileCombatModule()).get(QueryBus);

    await expect(
      queryBus.execute(
        new GetCombatStateQuery({
          campaignId: 'campaign_1',
          system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.1.0' },
          sessionId: 'session_1'
        })
      )
    ).rejects.toThrow('No system module example-fantasy@0.1.0 in this spec');
  });

  it('exports the combat tools', async () => {
    const { combatTools } = (await compileCombatModule()).get(CombatConsumer);

    expect(
      createToolRegistry([combatTools], { turnContextAvailable: true }).tools.map(
        (tool) => tool.name
      )
    ).toEqual([
      'get_cadence_state',
      'start_combat',
      'end_combat',
      'add_combatant',
      'remove_combatant',
      'set_initiative_order',
      'advance_round',
      'start_combat_turn',
      'end_combat_turn',
      'consume_action_slot',
      'advance_time',
      'set_travel_pace',
      'start_rest',
      'complete_rest',
      'interrupt_rest'
    ]);
  });
});
