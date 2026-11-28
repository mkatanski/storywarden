import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { ModuleCheckModule } from './module-check.module';
import { ModuleCheckRunner } from './module-check-runner';

const openModules: TestingModule[] = [];

/** module-check's root module on the repository's `systems/`, as the CLI resolves it. */
async function compileModuleCheckModule() {
  const moduleRef = await Test.createTestingModule({
    imports: [ModuleCheckModule.forRoot({ systemsRoot: REPO_SYSTEMS_ROOT })]
  }).compile();
  openModules.push(moduleRef);
  return moduleRef;
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
});

describe('ModuleCheckModule', () => {
  it('checks the modules under its systems root, without a database or a context module', async () => {
    const runner = (await compileModuleCheckModule()).get(ModuleCheckRunner);

    expect(runner.check().modules.map((module) => `${module.id}@${module.version}`)).toEqual([
      'dnd5e-basic@1.0.0',
      'example-fantasy@0.2.0',
      'reference-adventure@0.1.0'
    ]);
    expect(runner.check({ id: 'reference-adventure', version: '0.1.0' })).toMatchObject({
      modules: [{ id: 'reference-adventure', version: '0.1.0' }],
      diagnostics: [],
      hasErrors: false
    });
  });
});
