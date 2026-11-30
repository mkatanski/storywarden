import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { closeGameSystems, openGameSystems } from '../../testing/game-systems-fixture';
import { REPO_SYSTEMS_ROOT } from '../../testing/systems-root';
import { GetSystemModuleQuery } from './get-system-module.query';
import { ListInstalledSystemsQuery } from './list-installed-systems.query';

const tempDirs: string[] = [];

afterEach(async () => {
  await closeGameSystems();

  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A systems root of its own with a copy of the repository's `example-fantasy@0.2.0`. */
function createSystemsRoot() {
  const systemsRoot = mkdtempSync(path.join(os.tmpdir(), 'system-module-queries-'));
  tempDirs.push(systemsRoot);
  cpSync(
    path.join(REPO_SYSTEMS_ROOT, 'example-fantasy', '0.2.0'),
    path.join(systemsRoot, 'example-fantasy', '0.2.0'),
    { recursive: true }
  );
  return systemsRoot;
}

describe('ListInstalledSystemsHandler', () => {
  it('lists every installed module, sorted by id and then version', async () => {
    const { queryBus } = await openGameSystems();

    const modules = await queryBus.execute(new ListInstalledSystemsQuery());

    expect(modules.map((module) => `${module.id}@${module.version}`)).toEqual([
      'example-fantasy@0.2.0',
      'reference-adventure@0.1.0',
      'srd5e-basic@1.0.0'
    ]);
  });

  it('lists a module installed after the first listing', async () => {
    const systemsRoot = createSystemsRoot();
    const { queryBus } = await openGameSystems(systemsRoot);

    await expect(queryBus.execute(new ListInstalledSystemsQuery())).resolves.toHaveLength(1);
    cpSync(
      path.join(REPO_SYSTEMS_ROOT, 'reference-adventure', '0.1.0'),
      path.join(systemsRoot, 'reference-adventure', '0.1.0'),
      { recursive: true }
    );

    await expect(queryBus.execute(new ListInstalledSystemsQuery())).resolves.toHaveLength(2);
  });
});

describe('GetSystemModuleHandler', () => {
  it('loads the installed module of a pin', async () => {
    const { queryBus } = await openGameSystems();

    await expect(
      queryBus.execute(
        new GetSystemModuleQuery({ systemModuleId: 'srd5e-basic', systemModuleVersion: '1.0.0' })
      )
    ).resolves.toMatchObject({ id: 'srd5e-basic', version: '1.0.0' });
  });

  it('refuses a pin no installed module folder matches', async () => {
    const { queryBus } = await openGameSystems(createSystemsRoot());

    await expect(
      queryBus.execute(
        new GetSystemModuleQuery({
          systemModuleId: 'example-fantasy',
          systemModuleVersion: '9.9.9'
        })
      )
    ).rejects.toThrow('Installed system not found: example-fantasy@9.9.9');
    await expect(
      queryBus.execute(
        new GetSystemModuleQuery({ systemModuleId: 'missing-system', systemModuleVersion: '0.2.0' })
      )
    ).rejects.toThrow('Installed system not found: missing-system@0.2.0');
  });
});
