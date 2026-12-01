import { Injectable } from '@nestjs/common';
import { CommandBus, CqrsModule } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { DatabaseModule, DatabaseOptions, GameDatabase } from '@storywarden/core/database';
import { createToolRegistry } from '@storywarden/core/mcp';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import { EventLogRepository } from '@storywarden/audit';
import { CharacterRepository, CombatantRemoval } from '@storywarden/characters';
import {
  charactersSystem,
  CharactersPortsModule,
  StaticAdvancementProviders,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource
} from '@storywarden/characters/testing';
import { ChecksModule } from './checks.module';
import { ResolveCheckCommand } from './application/commands/resolve-check.command';
import { DiceSeeds } from './application/ports/dice-seeds.port';
import { CryptoDiceSeeds, DICE_SEED_LIMIT } from './infrastructure/crypto-dice-seeds';
import { ChecksTools } from './presenters/mcp/checks.tools';
import { DiceTools } from './presenters/mcp/dice.tools';
import { ChecksPortsModule } from './testing/checks-ports';
import { checksPin, StaticChecksSystemSource } from './testing/checks-systems';

/**
 * A provider outside `ChecksModule` that injects every provider the module exports.
 * `moduleRef.get` finds a provider the module does not export too, so only an importer proves the
 * exports: a missing one fails the compile with "Nest can't resolve dependencies".
 */
@Injectable()
class ChecksConsumer {
  constructor(
    readonly diceTools: DiceTools,
    readonly checksTools: ChecksTools
  ) {}
}

/** Combat implements the port `CharactersModule` injects; no subject here is in an encounter. */
class NoCombatants extends CombatantRemoval {
  override removeSubjectCombatants(): string[] {
    return [];
  }
}

const openModules: TestingModule[] = [];

async function compileChecksModule() {
  const moduleRef = await Test.createTestingModule({
    imports: [
      DatabaseModule.forRootAsync({ useFactory: () => new DatabaseOptions(':memory:') }),
      // The root module's buses, on which the module's handlers register.
      CqrsModule.forRoot(),
      CharactersPortsModule.forSpec({
        systems: new StaticCharactersSystemSource(charactersSystem()),
        advancementProviders: new StaticAdvancementProviders(),
        rulesLookups: new StaticCharacterRulesLookups(),
        combatantRemoval: new NoCombatants()
      }),
      ChecksPortsModule.forSpec({
        systems: new StaticChecksSystemSource({
          resolution: {
            profiles: [
              {
                id: 'stealth',
                kind: 'check',
                modifier: {
                  terms: [
                    {
                      label: 'Stealth total',
                      source: 'derived_cache',
                      scope: 'actor',
                      path: '/checks/stealth/total'
                    }
                  ]
                }
              }
            ]
          }
        })
      }),
      ChecksModule
    ],
    providers: [ChecksConsumer]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the handlers when the application bootstraps.
  await moduleRef.init();
  return moduleRef;
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
});

describe('ChecksModule', () => {
  it("registers the check commands, which resolve in the campaign of the call on its stored character and its pin's profiles", async () => {
    const moduleRef = await compileChecksModule();
    const db = moduleRef.get<GameDatabase>(GameDatabase).connection;
    const commandBus = moduleRef.get(CommandBus);
    const campaignId = seedCampaign(db);
    const session = {
      campaignId,
      system: checksPin,
      sessionId: seedSession(db, { campaignId })
    };
    const request = {
      profileId: 'stealth',
      actorSubject: { kind: 'character' as const, id: 'pc_1' },
      actor: { source: 'rolled' as const },
      target: { kind: 'dc' as const, value: 12, visibility: 'public' as const }
    };

    moduleRef.get<CharacterRepository>(CharacterRepository).upsert({
      id: 'pc_1',
      campaignId,
      systemModuleId: checksPin.systemModuleId,
      systemModuleVersion: checksPin.systemModuleVersion,
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {},
      derivedCache: { checks: { stealth: { total: 5 } } }
    });

    const result = await commandBus.execute(new ResolveCheckCommand(session, request));

    expect(result).toMatchObject({
      kind: 'check',
      profileId: 'stealth',
      rolls: [{ notation: '1d20', seed: expect.any(Number), rollAlgorithm: 2 }],
      modifiers: [{ label: 'Stealth total', value: 5, source: 'derived_cache' }]
    });
    // A public check is logged public, with its seed and the version of the algorithm that rolled
    // it, and the owner audit lists it as every roll.
    expect(
      moduleRef
        .get<EventLogRepository>(EventLogRepository)
        .listOwnerAudit(session.sessionId)
        .map((event) => [event.kind, event.payload, event.visibility])
    ).toEqual([['resolution_resolved', result, 'public']]);

    const otherCampaignId = seedCampaign(db);

    await expect(
      commandBus.execute(
        new ResolveCheckCommand(
          {
            campaignId: otherCampaignId,
            system: checksPin,
            sessionId: seedSession(db, { campaignId: otherCampaignId })
          },
          request
        )
      )
    ).rejects.toThrow('Resolution character not found: pc_1');
  });

  it("draws every roll's seed from Node's secure random source", async () => {
    const moduleRef = await compileChecksModule();
    const diceSeeds = moduleRef.get<DiceSeeds>(DiceSeeds);

    expect(diceSeeds).toBeInstanceOf(CryptoDiceSeeds);
    expect(diceSeeds.next()).toBeLessThan(DICE_SEED_LIMIT);
  });

  it('exports the dice tools, which roll and log in the session of the call', async () => {
    const moduleRef = await compileChecksModule();
    const { diceTools } = moduleRef.get(ChecksConsumer);
    const db = moduleRef.get<GameDatabase>(GameDatabase).connection;
    const campaignId = seedCampaign(db);
    const sessionId = seedSession(db, { campaignId });
    const registry = createToolRegistry([diceTools], { turnContextAvailable: true });

    expect(registry.tools.map((tool) => tool.name)).toEqual(['roll_dice']);

    const roll = await registry
      .bind({ campaignId, system: checksPin, sessionId })
      .execute('roll_dice', { notation: '1d20' });

    expect(roll).toMatchObject({ notation: '1d20', seed: expect.any(Number), modifier: 0 });
    expect(roll).not.toHaveProperty('rollAlgorithm');
    // The stored roll keeps the version of the algorithm that rolled it; the GM's result does not.
    expect(
      moduleRef
        .get<EventLogRepository>(EventLogRepository)
        .listOwnerAudit(sessionId)
        .map((event) => [event.kind, event.payload, event.visibility])
    ).toEqual([['dice_rolled', { ...roll, rollAlgorithm: 2 }, 'owner_audit']]);
  });

  it('exports the check tools', async () => {
    const { checksTools } = (await compileChecksModule()).get(ChecksConsumer);

    expect(
      createToolRegistry([checksTools], { turnContextAvailable: true }).tools.map(
        (tool) => tool.name
      )
    ).toEqual(['resolve_check', 'resolve_save', 'resolve_attack', 'resolve_contest']);
  });
});
