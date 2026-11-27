import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createModuleDiagnosticsSink } from '#domains/game-system/diagnostics.js';
import { resolveReadableModulePath } from '#domains/game-system/validation/module-paths.js';

function createModuleTree() {
  const base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'module-paths-')));
  const rootDir = path.join(base, 'module');
  const outsideDir = path.join(base, 'outside');

  mkdirSync(path.join(rootDir, 'schema'), { recursive: true });
  mkdirSync(path.join(rootDir, 'prompts'), { recursive: true });
  mkdirSync(outsideDir, { recursive: true });
  writeFileSync(path.join(rootDir, 'schema', 'character.yaml'), 'type: object\n');
  writeFileSync(path.join(outsideDir, 'character.yaml'), 'type: object\n');

  return { rootDir, outsideDir };
}

function resolve(
  rootDir: string,
  relativePath: string,
  kind: 'file' | 'directory',
  failureCode?: string
) {
  const sink = createModuleDiagnosticsSink({ rootDir, moduleId: 'demo', moduleVersion: '1.0.0' });
  const resolved = resolveReadableModulePath(
    sink,
    relativePath,
    kind,
    'schema.character',
    failureCode
  );

  return {
    resolved,
    diagnostics: sink.diagnostics.map(({ code, message, file }) => ({ code, message, file }))
  };
}

describe('resolveReadableModulePath', () => {
  it('returns the real path of a readable file inside the module', () => {
    const { rootDir } = createModuleTree();

    expect(resolve(rootDir, 'schema/character.yaml', 'file')).toEqual({
      resolved: path.join(rootDir, 'schema', 'character.yaml'),
      diagnostics: []
    });
  });

  it('reports a missing file or directory without the filesystem error text', () => {
    const { rootDir } = createModuleTree();

    expect(resolve(rootDir, 'schema/missing.yaml', 'file').diagnostics).toEqual([
      {
        code: 'module_file_invalid',
        message: 'Expected schema.character to resolve to a file: schema/missing.yaml',
        file: 'schema/missing.yaml'
      }
    ]);
    expect(resolve(rootDir, 'schema/character.yaml/nested', 'directory').diagnostics).toEqual([
      {
        code: 'module_directory_invalid',
        message:
          'Expected schema.character to resolve to a directory: schema/character.yaml/nested',
        file: 'schema/character.yaml/nested'
      }
    ]);
  });

  it('reports a path of the wrong kind', () => {
    const { rootDir } = createModuleTree();

    expect(resolve(rootDir, 'prompts', 'file').diagnostics).toEqual([
      {
        code: 'module_file_invalid',
        message: 'Expected schema.character to resolve to a file: prompts',
        file: 'prompts'
      }
    ]);
  });

  it('reports paths that escape the module root, lexically or through a symlink', () => {
    const { rootDir, outsideDir } = createModuleTree();

    symlinkSync(outsideDir, path.join(rootDir, 'linked'), 'dir');

    for (const relativePath of ['../outside/character.yaml', 'linked/character.yaml']) {
      expect(resolve(rootDir, relativePath, 'file').diagnostics).toEqual([
        {
          code: 'module_file_invalid',
          message: `Resolved module path "${relativePath}" escapes module root "${rootDir}"`,
          file: relativePath
        }
      ]);
    }
  });

  it.skipIf(process.getuid?.() === 0)('reports a file that may not be read', () => {
    const { rootDir } = createModuleTree();
    const lockedPath = path.join(rootDir, 'schema', 'locked.yaml');

    writeFileSync(lockedPath, 'type: object\n');
    chmodSync(lockedPath, 0o000);

    try {
      expect(resolve(rootDir, 'schema/locked.yaml', 'file').diagnostics).toEqual([
        {
          code: 'module_file_invalid',
          message: 'Expected schema.character to be readable: schema/locked.yaml',
          file: 'schema/locked.yaml'
        }
      ]);
    } finally {
      chmodSync(lockedPath, 0o644);
    }
  });

  it('uses the failure code the caller passes', () => {
    const { rootDir } = createModuleTree();

    expect(
      resolve(rootDir, 'schema/missing.yaml', 'file', 'module_compendium_invalid').diagnostics
    ).toEqual([
      {
        code: 'module_compendium_invalid',
        message: 'Expected schema.character to resolve to a file: schema/missing.yaml',
        file: 'schema/missing.yaml'
      }
    ]);
  });
});
