import { Injectable } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { DatabaseModule, DatabaseOptions } from '@storywarden/core/database';
import { createToolRegistry } from '@storywarden/core/mcp';
import { RulesModule } from './rules.module';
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
      RulesPortsModule.forSpec({ systems: new StaticRulesSystemSource() }),
      RulesModule
    ],
    providers: [RulesConsumer]
  }).compile();
  openModules.push(moduleRef);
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

    expect(rules.search('stealth', { packId: 'demo@0.1.0' })).toEqual([
      {
        packId: 'demo@0.1.0',
        sectionId: 'stealth',
        title: 'Stealth',
        text: 'Roll stealth when sneaking.'
      }
    ]);
    expect(rules.search('stealth', { packId: 'other@0.1.0' })).toEqual([]);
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
