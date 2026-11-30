import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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

/** Copies `example-fantasy@0.2.0` to `<id>/<version>/` under `systemsRoot`, as that module. */
function copyAs(systemsRoot: string, id: string, version: string) {
  const target = path.join(systemsRoot, id, version);
  const manifest = path.join(target, 'module.yaml');

  cpSync(path.join(REPO_SYSTEMS_ROOT, 'example-fantasy', '0.2.0'), target, { recursive: true });
  writeFileSync(
    manifest,
    readFileSync(manifest, 'utf8')
      .replace('id: example-fantasy', `id: ${id}`)
      .replace('version: 0.2.0', `version: ${version}`)
  );
}

/**
 * Links `linked/` under `systemsRoot` to a folder outside it that holds `linked@1.0.0`, so the
 * module folder `linked/1.0.0/` escapes the systems root.
 */
function linkModuleFromOutside(systemsRoot: string) {
  const outside = mkdtempSync(path.join(os.tmpdir(), 'game-system-registry-outside-'));
  tempDirs.push(outside);
  copyAs(outside, 'linked', '1.0.0');
  symlinkSync(path.join(outside, 'linked'), path.join(systemsRoot, 'linked'), 'dir');
}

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
      { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
      { systemModuleId: 'reference-adventure', systemModuleVersion: '0.1.0' },
      { systemModuleId: 'srd5e-basic', systemModuleVersion: '1.0.0' }
    ]);
    expect(registry.list().map((module) => `${module.id}@${module.version}`)).toEqual([
      'example-fantasy@0.2.0',
      'reference-adventure@0.1.0',
      'srd5e-basic@1.0.0'
    ]);
    expect(registry.list()[0]).toBe(registry.get(exampleFantasy));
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

    expect(() => registry.get(missing)).toThrow(/ENOENT/);

    copyAs(systemsRoot, 'example-fantasy', '9.9.9');

    expect(registry.get(missing)).toMatchObject({ id: 'example-fantasy', version: '9.9.9' });
  });

  it('refuses a folder whose module names another pin, and leaves it out of the list', () => {
    const systemsRoot = createSystemsRoot();
    const registry = createGameSystemRegistry(systemsRoot);

    cpSync(
      path.join(systemsRoot, 'example-fantasy', '0.2.0'),
      path.join(systemsRoot, 'example-fantasy', '9.9.9'),
      { recursive: true }
    );

    expect(() =>
      registry.get({ systemModuleId: 'example-fantasy', systemModuleVersion: '9.9.9' })
    ).toThrow('System module folder example-fantasy/9.9.9 holds example-fantasy@0.2.0');
    expect(registry.list().map((module) => `${module.id}@${module.version}`)).toEqual([
      'example-fantasy@0.2.0'
    ]);
  });

  it('leaves a module folder that escapes the systems root out of the list, and refuses its pin', () => {
    const systemsRoot = createSystemsRoot();
    const registry = createGameSystemRegistry(systemsRoot);

    linkModuleFromOutside(systemsRoot);

    expect(registry.installed()).toContainEqual({
      systemModuleId: 'linked',
      systemModuleVersion: '1.0.0'
    });
    expect(registry.list().map((module) => `${module.id}@${module.version}`)).toEqual([
      'example-fantasy@0.2.0'
    ]);
    expect(() => registry.get({ systemModuleId: 'linked', systemModuleVersion: '1.0.0' })).toThrow(
      /escapes systems root/
    );
  });
});
