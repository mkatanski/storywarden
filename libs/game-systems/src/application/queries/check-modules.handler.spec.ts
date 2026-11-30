import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { closeGameSystems, openGameSystems } from '../../testing/game-systems-fixture';
import { CheckModulesQuery } from './check-modules.query';

afterEach(closeGameSystems);

describe('CheckModulesHandler', () => {
  it('checks every module installed under the systems root against the built-in providers', async () => {
    const { queryBus } = await openGameSystems();

    const run = await queryBus.execute(new CheckModulesQuery());

    expect(run.hasErrors).toBe(false);
    expect(run.diagnostics).toEqual([]);
    expect(run.modules.map((module) => `${module.id}@${module.version}`)).toEqual([
      'example-fantasy@0.2.0',
      'reference-adventure@0.1.0',
      'srd5e-basic@1.0.0'
    ]);
  });

  it('checks the one module a target names, and reports a target that names none', async () => {
    const { queryBus } = await openGameSystems();

    await expect(
      queryBus.execute(new CheckModulesQuery({ id: 'reference-adventure', version: '0.1.0' }))
    ).resolves.toMatchObject({
      hasErrors: false,
      modules: [expect.objectContaining({ id: 'reference-adventure', version: '0.1.0' })]
    });
    await expect(
      queryBus.execute(new CheckModulesQuery({ id: 'missing-system' }))
    ).resolves.toEqual({
      modules: [],
      diagnostics: [
        {
          severity: 'error',
          code: 'module_not_found',
          message: 'No installed module matched missing-system',
          moduleId: 'missing-system',
          moduleVersion: undefined
        }
      ],
      hasErrors: true
    });
  });
});
