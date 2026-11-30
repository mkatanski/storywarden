import { QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { CheckModulesQuery } from '@storywarden/game-systems';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { ModuleCheckModule } from './module-check.module';

const openModules: TestingModule[] = [];

/** module-check's root module on the repository's `systems/`, as the CLI resolves it. */
async function compileModuleCheckModule() {
  const moduleRef = await Test.createTestingModule({
    imports: [ModuleCheckModule.forRoot({ systemsRoot: REPO_SYSTEMS_ROOT })]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the handlers when the application bootstraps.
  await moduleRef.init();
  return moduleRef;
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
});

describe('ModuleCheckModule', () => {
  it('checks the modules under its systems root, without a database or a context module', async () => {
    const queryBus = (await compileModuleCheckModule()).get(QueryBus);
    const all = await queryBus.execute(new CheckModulesQuery());

    expect(all.modules.map((module) => `${module.id}@${module.version}`)).toEqual([
      'example-fantasy@0.2.0',
      'reference-adventure@0.1.0',
      'srd5e-basic@1.0.0'
    ]);
    await expect(
      queryBus.execute(new CheckModulesQuery({ id: 'reference-adventure', version: '0.1.0' }))
    ).resolves.toMatchObject({
      modules: [{ id: 'reference-adventure', version: '0.1.0' }],
      diagnostics: [],
      hasErrors: false
    });
  });
});
