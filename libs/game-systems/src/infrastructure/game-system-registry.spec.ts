import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createGameSystemRegistry } from '../testing/providers';
import { REPO_SYSTEMS_ROOT } from '../testing/systems-root';

const tempDirs: string[] = [];

/** A systems root of its own with a copy of the repository's `example-fantasy@0.2.0`. */
function createSystemsRoot() {
  const systemsRoot = mkdtempSync(path.join(os.tmpdir(), 'game-system-registry-'));
  tempDirs.push(systemsRoot);
  cpSync(
    path.join(REPO_SYSTEMS_ROOT, 'example-fantasy', '0.2.0'),
    path.join(systemsRoot, 'example-fantasy', '0.2.0'),
    { recursive: true }
  );
  return systemsRoot;
}

const exampleFantasy = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('GameSystemRegistry', () => {
  it('loads a pinned module once and serves it from its cache afterwards', () => {
    const systemsRoot = createSystemsRoot();
    const registry = createGameSystemRegistry(systemsRoot);
    const loaded = registry.get(exampleFantasy);

    // With the module gone from disk, only the cache can still answer.
    rmSync(path.join(systemsRoot, 'example-fantasy'), { recursive: true });

    expect(loaded).toMatchObject({ id: 'example-fantasy', version: '0.2.0' });
    expect(registry.get(exampleFantasy)).toBe(loaded);
  });

  it('keeps one cache per registry', () => {
    const systemsRoot = createSystemsRoot();

    expect(createGameSystemRegistry(systemsRoot).get(exampleFantasy)).not.toBe(
      createGameSystemRegistry(systemsRoot).get(exampleFantasy)
    );
  });

  it('lists the installed modules in order, from the same cache as get', () => {
    const registry = createGameSystemRegistry();
    const pins = registry.installed();

    expect(pins).toEqual([
      { systemModuleId: 'dnd5e-basic', systemModuleVersion: '1.0.0' },
      { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
      { systemModuleId: 'reference-adventure', systemModuleVersion: '0.1.0' }
    ]);
    expect(registry.list().map((module) => `${module.id}@${module.version}`)).toEqual([
      'dnd5e-basic@1.0.0',
      'example-fantasy@0.2.0',
      'reference-adventure@0.1.0'
    ]);
    expect(registry.list()[1]).toBe(registry.get(exampleFantasy));
  });

  it('refuses a pin that escapes the systems root', () => {
    const registry = createGameSystemRegistry(createSystemsRoot());

    expect(() => registry.get({ systemModuleId: '..', systemModuleVersion: 'outside' })).toThrow(
      /escapes systems root/
    );
  });

  it('caches no module that fails to load, so the next lookup tries again', () => {
    const systemsRoot = createSystemsRoot();
    const registry = createGameSystemRegistry(systemsRoot);
    const missing = { systemModuleId: 'example-fantasy', systemModuleVersion: '9.9.9' };

    expect(() => registry.get(missing)).toThrow();

    cpSync(
      path.join(systemsRoot, 'example-fantasy', '0.2.0'),
      path.join(systemsRoot, 'example-fantasy', '9.9.9'),
      { recursive: true }
    );

    expect(registry.get(missing)).toMatchObject({ id: 'example-fantasy', version: '0.2.0' });
  });
});
