import { Injectable } from '@nestjs/common';
import { CqrsModule, QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { AdvancementProviders } from '@storywarden/characters';
import { expect } from '@storywarden/shared/testing';
import { GameSystemsModule } from './game-systems.module';
import { CheckModulesQuery } from './application/queries/check-modules.query';
import { GetSystemModuleQuery } from './application/queries/get-system-module.query';
import { ListInstalledSystemsQuery } from './application/queries/list-installed-systems.query';
import { ModuleInspector } from './application/ports/module-inspector.port';
import { FileSystemModuleInspector } from './infrastructure/filesystem-module-inspector';
import { BuiltInAdvancementProviders } from './infrastructure/built-in-advancement-providers';
import { GameSystemRegistry } from './infrastructure/game-system-registry';
import { GameSystemsOptions } from './application/game-systems-options';
import { REPO_SYSTEMS_ROOT } from './testing/systems-root';

/**
 * A provider outside `GameSystemsModule` that injects every provider the module exports.
 * `moduleRef.get` finds a provider the module does not export too, so only an importer proves the
 * exports: a missing one fails the compile with "Nest can't resolve dependencies".
 */
@Injectable()
class GameSystemsConsumer {
  constructor(
    readonly options: GameSystemsOptions,
    readonly advancementProviders: BuiltInAdvancementProviders,
    readonly systems: GameSystemRegistry,
    readonly inspector: ModuleInspector
  ) {}
}

const openModules: TestingModule[] = [];

async function compileGameSystemsModule() {
  const moduleRef = await Test.createTestingModule({
    // No database and no context module: module-check boots this module on its own, with the
    // buses its handlers register on.
    imports: [CqrsModule.forRoot(), GameSystemsModule.forRoot({ systemsRoot: REPO_SYSTEMS_ROOT })],
    providers: [GameSystemsConsumer]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the handlers when the application bootstraps.
  await moduleRef.init();
  return moduleRef;
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
});

describe('GameSystemsModule', () => {
  it('exports its systems root, the built-in advancement providers, the registry of the modules under that root and the module inspector', async () => {
    const moduleRef = await compileGameSystemsModule();
    const { options, advancementProviders, systems, inspector } =
      moduleRef.get(GameSystemsConsumer);

    expect(options.systemsRoot).toBe(REPO_SYSTEMS_ROOT);

    expect(inspector).toBeInstanceOf(FileSystemModuleInspector);

    expect(Object.keys(advancementProviders.registry)).toEqual(['dnd5e_srd_v1']);
    // Its own handlers read the same providers through characters' port.
    expect(moduleRef.get<AdvancementProviders>(AdvancementProviders)).toBe(advancementProviders);
    expect(
      systems.get({ systemModuleId: 'dnd5e-basic', systemModuleVersion: '1.0.0' })
    ).toMatchObject({
      id: 'dnd5e-basic',
      version: '1.0.0',
      advancementDerivedActorState: { provider: 'dnd5e_srd_v1' }
    });
  });

  it('registers the queries, which list, load and check the modules under that root', async () => {
    const queryBus = (await compileGameSystemsModule()).get(QueryBus);
    const pin = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

    await expect(queryBus.execute(new ListInstalledSystemsQuery())).resolves.toHaveLength(3);
    await expect(queryBus.execute(new GetSystemModuleQuery(pin))).resolves.toMatchObject({
      id: 'example-fantasy',
      version: '0.2.0'
    });
    await expect(
      queryBus.execute(new CheckModulesQuery({ id: 'example-fantasy', version: '0.2.0' }))
    ).resolves.toMatchObject({ hasErrors: false, diagnostics: [] });
  });
});
