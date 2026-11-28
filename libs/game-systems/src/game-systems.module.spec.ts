import { Injectable } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { GameSystemsModule } from './game-systems.module';
import { ModuleInspector } from './application/ports/module-inspector.port';
import { FileSystemModuleInspector } from './infrastructure/filesystem-module-inspector';
import { BuiltInAdvancementProviders } from './infrastructure/built-in-advancement-providers';
import { GameSystemRegistry } from './infrastructure/game-system-registry';
import { GameSystemsOptions } from './infrastructure/game-systems-options';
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
    // No database and no context module: module-check boots this module on its own.
    imports: [GameSystemsModule.forRoot({ systemsRoot: REPO_SYSTEMS_ROOT })],
    providers: [GameSystemsConsumer]
  }).compile();
  openModules.push(moduleRef);
  return moduleRef;
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
});

describe('GameSystemsModule', () => {
  it('exports its systems root, the built-in advancement providers, the registry of the modules under that root and the module inspector', async () => {
    const { options, advancementProviders, systems, inspector } = (
      await compileGameSystemsModule()
    ).get(GameSystemsConsumer);

    expect(options.systemsRoot).toBe(REPO_SYSTEMS_ROOT);

    expect(inspector).toBeInstanceOf(FileSystemModuleInspector);

    expect(Object.keys(advancementProviders.registry)).toEqual(['dnd5e_srd_v1']);
    expect(
      systems.get({ systemModuleId: 'dnd5e-basic', systemModuleVersion: '1.0.0' })
    ).toMatchObject({
      id: 'dnd5e-basic',
      version: '1.0.0',
      advancementDerivedActorState: { provider: 'dnd5e_srd_v1' }
    });
  });
});
