import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { discoverInstalledModules } from '#domains/game-system/discovery.js';

describe('discoverInstalledModules', () => {
  it('finds versioned modules under systems/<id>/<version>', () => {
    const modules = discoverInstalledModules(new URL('../../../systems', import.meta.url));

    expect(modules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'example-fantasy',
          version: '0.2.0'
        })
      ])
    );
  });

  it('ignores non-directories under systems/<id>', () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'discovery test-'));
    const systemsDir = path.join(rootDir, 'systems');
    const moduleDir = path.join(systemsDir, 'example-fantasy');

    fs.mkdirSync(moduleDir, { recursive: true });
    fs.mkdirSync(path.join(moduleDir, '0.2.0'));
    fs.writeFileSync(path.join(moduleDir, 'README.md'), '# ignore me');

    const modules = discoverInstalledModules(pathToFileURL(systemsDir));

    expect(modules).toEqual([
      {
        id: 'example-fantasy',
        version: '0.2.0',
        rootDir: path.join(moduleDir, '0.2.0')
      }
    ]);
  });

  it('returns installed modules in deterministic id/version order', () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'discovery order test-'));
    const systemsDir = path.join(rootDir, 'systems');

    fs.mkdirSync(path.join(systemsDir, 'beta', '0.2.0'), { recursive: true });
    fs.mkdirSync(path.join(systemsDir, 'alpha', '0.3.0'), { recursive: true });
    fs.mkdirSync(path.join(systemsDir, 'alpha', '0.1.0'), { recursive: true });
    fs.mkdirSync(path.join(systemsDir, 'beta', '0.1.0'), { recursive: true });

    const modules = discoverInstalledModules(pathToFileURL(systemsDir));

    expect(modules.map((module) => `${module.id}@${module.version}`)).toEqual([
      'alpha@0.1.0',
      'alpha@0.3.0',
      'beta@0.1.0',
      'beta@0.2.0'
    ]);
  });
});
