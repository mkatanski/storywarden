import { Injectable } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { DatabaseModule, DatabaseOptions, GameDatabase } from '@storywarden/core/database';
import { createToolRegistry } from '@storywarden/core/mcp';
import { seedCampaign } from '@storywarden/core/testing';
import { CharacterRepository, CombatantRemoval } from '@storywarden/characters';
import {
  charactersSystem,
  CharactersPortsModule,
  StaticAdvancementProviders,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource
} from '@storywarden/characters/testing';
import { ChecksModule } from './checks.module';
import { ChecksService } from './application/checks.service';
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
    readonly checksService: ChecksService,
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
  return moduleRef;
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
});

describe('ChecksModule', () => {
  it('exports the checks service', async () => {
    const { checksService } = (await compileChecksModule()).get(ChecksConsumer);

    expect(checksService).toBeInstanceOf(ChecksService);
  });

  it("resolves a check in the campaign of the call, on its stored character and its pin's profiles", async () => {
    const moduleRef = await compileChecksModule();
    const db = moduleRef.get<GameDatabase>(GameDatabase).connection;
    const { checksService } = moduleRef.get(ChecksConsumer);
    const campaignId = seedCampaign(db);
    const campaign = { campaignId, system: checksPin };
    const request = {
      profileId: 'stealth',
      actorSubject: { kind: 'character' as const, id: 'pc_1' },
      actor: { source: 'rolled' as const, seed: 7 },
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

    expect(checksService.resolveCheck(campaign, request)).toMatchObject({
      kind: 'check',
      profileId: 'stealth',
      modifiers: [{ label: 'Stealth total', value: 5, source: 'derived_cache' }]
    });
    expect(() =>
      checksService.resolveCheck({ campaignId: seedCampaign(db), system: checksPin }, request)
    ).toThrow('Resolution character not found: pc_1');
  });

  it('exports the dice tools', async () => {
    const { diceTools } = (await compileChecksModule()).get(ChecksConsumer);

    expect(
      createToolRegistry([diceTools], { turnContextAvailable: true }).tools.map((tool) => tool.name)
    ).toEqual(['roll_dice']);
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
