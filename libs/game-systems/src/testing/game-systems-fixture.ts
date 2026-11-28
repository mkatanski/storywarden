import { CqrsModule, QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { GameSystemsModule } from '../game-systems.module';
import { REPO_SYSTEMS_ROOT } from './systems-root';

/** The game systems context of a spec, on an initialized testing module. */
export type GameSystemsFixture = {
  moduleRef: TestingModule;
  queryBus: QueryBus;
};

const openModules: TestingModule[] = [];

/**
 * `GameSystemsModule` on the modules under `systemsRoot`, by default the repository's `systems/`,
 * with the buses of `CqrsModule`. The module is initialized, so the buses know its handlers;
 * `closeGameSystems` closes it.
 */
export async function openGameSystems(
  systemsRoot = REPO_SYSTEMS_ROOT
): Promise<GameSystemsFixture> {
  const moduleRef = await Test.createTestingModule({
    imports: [CqrsModule.forRoot(), GameSystemsModule.forRoot({ systemsRoot })]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the handlers when the application bootstraps.
  await moduleRef.init();

  return { moduleRef, queryBus: moduleRef.get(QueryBus) };
}

/** Closes every testing module `openGameSystems` opened; specs call it after each test. */
export async function closeGameSystems(): Promise<void> {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
}
