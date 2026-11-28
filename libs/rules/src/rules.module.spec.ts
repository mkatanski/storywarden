import { Injectable } from '@nestjs/common';
import { CommandBus, CqrsModule } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { EventLogRepository } from '@storywarden/audit';
import { DatabaseModule, DatabaseOptions, GameDatabase } from '@storywarden/core/database';
import { createToolRegistry } from '@storywarden/core/mcp';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import { RulesModule } from './rules.module';
import { IndexRulesPackCommand } from './application/commands/index-rules-pack.command';
import { LookUpRulesCommand } from './application/commands/look-up-rules.command';
import { RulesRepository } from './application/ports/rules.repository';
import { DrizzleRulesRepository } from './infrastructure/persistence/drizzle-rules.repository';
import { RulesTools } from './presenters/mcp/rules.tools';
import { RulesPortsModule } from './testing/rules-ports';
import { StaticRulesSystemSource } from './testing/rules-systems';

/**
 * A provider outside `RulesModule` that injects every provider the module exports.
 * `moduleRef.get` finds a provider the module does not export too, so only an importer proves the
 * exports: a missing one fails the compile with "Nest can't resolve dependencies".
 */
@Injectable()
class RulesConsumer {
  constructor(
    readonly rules: RulesRepository,
    readonly rulesTools: RulesTools
  ) {}
}

const openModules: TestingModule[] = [];

async function compileRulesModule() {
  const moduleRef = await Test.createTestingModule({
    imports: [
      DatabaseModule.forRootAsync({ useFactory: () => new DatabaseOptions(':memory:') }),
      // The root module's buses, on which the module's handlers register.
      CqrsModule.forRoot(),
      RulesPortsModule.forSpec({
        systems: new StaticRulesSystemSource({
          id: 'demo',
          version: '0.1.0',
          rules: [
            {
              id: 'stealth',
              title: 'Stealth',
              text: 'Roll stealth when sneaking.',
              tags: [],
              linkedRules: [],
              relationships: [],
              source: []
            }
          ]
        })
      }),
      RulesModule
    ],
    providers: [RulesConsumer]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the handlers when the application bootstraps.
  await moduleRef.init();
  return moduleRef;
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
});

describe('RulesModule', () => {
  it('exports the rules repository port, bound to its Drizzle adapter, which indexes and searches a pack', async () => {
    const { rules } = (await compileRulesModule()).get(RulesConsumer);

    expect(rules).toBeInstanceOf(DrizzleRulesRepository);

    rules.indexPack({
      id: 'demo@0.1.0',
      system: 'demo',
      version: '0.1.0',
      sections: [{ id: 'stealth', title: 'Stealth', text: 'Roll stealth when sneaking.' }]
    });

    expect(rules.search({ packId: 'demo@0.1.0', term: 'stealth' })).toEqual([
      {
        packId: 'demo@0.1.0',
        sectionId: 'stealth',
        title: 'Stealth',
        text: 'Roll stealth when sneaking.'
      }
    ]);
    expect(rules.search({ packId: 'other@0.1.0', term: 'stealth' })).toEqual([]);
  });

  it('registers the rules commands, which index the pinned pack and look rules up in it', async () => {
    const moduleRef = await compileRulesModule();
    const db = moduleRef.get<GameDatabase>(GameDatabase).connection;
    const commandBus = moduleRef.get(CommandBus);
    const campaignId = seedCampaign(db, { systemModuleId: 'demo', systemModuleVersion: '0.1.0' });
    const session = {
      campaignId,
      system: { systemModuleId: 'demo', systemModuleVersion: '0.1.0' },
      sessionId: seedSession(db, { campaignId })
    };

    await commandBus.execute(new IndexRulesPackCommand(session));

    await expect(commandBus.execute(new LookUpRulesCommand(session, 'sneaking'))).resolves.toEqual([
      {
        packId: 'demo@0.1.0',
        sectionId: 'stealth',
        title: 'Stealth',
        text: 'Roll stealth when sneaking.'
      }
    ]);
    expect(
      moduleRef
        .get<EventLogRepository>(EventLogRepository)
        .listRecent(session.sessionId)
        .map((event) => [event.kind, event.payload])
    ).toEqual([['rules_lookup', { query: 'sneaking' }]]);
  });

  it('exports the rules tools', async () => {
    const { rulesTools } = (await compileRulesModule()).get(RulesConsumer);

    expect(
      createToolRegistry([rulesTools], { turnContextAvailable: true }).tools.map(
        (tool) => tool.name
      )
    ).toEqual([
      'lookup_rules',
      'get_compendium_entry',
      'search_compendium',
      'get_related_compendium',
      'build_play_rules_bundle'
    ]);
  });
});
