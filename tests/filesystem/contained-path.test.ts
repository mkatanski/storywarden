import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertLexicallyContained,
  isPathInside,
  PathEscapeError,
  PathKindError,
  PathMissingError,
  resolveContainedReadablePath,
  resolveContainedRealPath
} from '../../src/filesystem/contained-path.js';

const escapeMessage = 'escapes root';

function thrownBy(operation: () => unknown): unknown {
  try {
    operation();
  } catch (error) {
    return error;
  }

  throw new Error('Expected the operation to throw');
}

function createTree() {
  const base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'contained-path-')));
  const root = path.join(base, 'root');
  const outside = path.join(base, 'outside');

  mkdirSync(path.join(root, 'rules'), { recursive: true });
  mkdirSync(outside, { recursive: true });
  writeFileSync(path.join(root, 'rules', 'core.yaml'), 'id: core\n');
  writeFileSync(path.join(outside, 'secret.yaml'), 'secret: true\n');

  return { base, root, outside };
}

describe('isPathInside', () => {
  it('accepts the root itself and paths below it', () => {
    expect(isPathInside('/srv/root', '/srv/root')).toBe(true);
    expect(isPathInside('/srv/root', '/srv/root/rules/core.yaml')).toBe(true);
  });

  it('rejects parents, siblings, and names that start with ..', () => {
    expect(isPathInside('/srv/root', '/srv')).toBe(false);
    expect(isPathInside('/srv/root', '/srv/root-sibling')).toBe(false);
    expect(isPathInside('/srv/root', '/srv/root/..data')).toBe(false);
  });
});

describe('assertLexicallyContained', () => {
  it('rejects .. escapes and absolute paths without reading the target', () => {
    const { root, outside } = createTree();

    for (const segments of [['..', 'outside'], ['rules/../../outside'], [outside], ['a', '/etc']]) {
      expect(() => assertLexicallyContained({ rootDir: root, segments, escapeMessage })).toThrow(
        PathEscapeError
      );
    }
  });

  it('accepts a missing target that stays inside the root', () => {
    const { root } = createTree();

    expect(
      assertLexicallyContained({ rootDir: root, segments: ['missing', '1.0.0'], escapeMessage })
    ).toEqual({ rootRealPath: root, absolutePath: path.join(root, 'missing', '1.0.0') });
  });
});

describe('resolveContainedRealPath', () => {
  it('returns the real path of a target inside the root', () => {
    const { root } = createTree();

    expect(
      resolveContainedRealPath({ rootDir: root, segments: ['rules', 'core.yaml'], escapeMessage })
    ).toBe(path.join(root, 'rules', 'core.yaml'));
  });

  it('resolves relative segments from baseDir', () => {
    const { root } = createTree();

    expect(
      resolveContainedRealPath({
        rootDir: root,
        baseDir: path.join(root, 'rules'),
        segments: ['core.yaml'],
        escapeMessage
      })
    ).toBe(path.join(root, 'rules', 'core.yaml'));
    expect(() =>
      resolveContainedRealPath({
        rootDir: root,
        baseDir: path.join(root, 'rules'),
        segments: ['../../outside/secret.yaml'],
        escapeMessage
      })
    ).toThrow(PathEscapeError);
  });

  it('rejects a symlink inside the root that leads outside it', () => {
    const { root, outside } = createTree();

    symlinkSync(outside, path.join(root, 'linked'), 'dir');

    const resolveLinked = () =>
      resolveContainedRealPath({
        rootDir: root,
        segments: ['linked', 'secret.yaml'],
        escapeMessage
      });

    expect(resolveLinked).toThrow(PathEscapeError);
    expect(resolveLinked).toThrow('escapes root');
  });

  it('follows a symlinked root to its real path', () => {
    const { base, root } = createTree();
    const linkedRoot = path.join(base, 'linked-root');

    symlinkSync(root, linkedRoot, 'dir');

    expect(
      resolveContainedRealPath({ rootDir: linkedRoot, segments: ['rules'], escapeMessage })
    ).toBe(path.join(root, 'rules'));
  });

  it('throws the realpath error, or a PathMissingError when given a message, for a missing target', () => {
    const { root } = createTree();

    expect(
      thrownBy(() =>
        resolveContainedRealPath({ rootDir: root, segments: ['missing.yaml'], escapeMessage })
      )
    ).toHaveProperty('code', 'ENOENT');

    const resolveMissing = () =>
      resolveContainedRealPath({
        rootDir: root,
        segments: ['missing.yaml'],
        escapeMessage,
        missingMessage: 'missing'
      });

    expect(resolveMissing).toThrow(PathMissingError);
    expect(resolveMissing).toThrow('missing');
  });
});

describe('resolveContainedReadablePath', () => {
  it('checks the target kind', () => {
    const { root } = createTree();
    const kindMessage = 'wrong kind';

    expect(
      resolveContainedReadablePath({
        rootDir: root,
        segments: ['rules'],
        kind: 'directory',
        escapeMessage,
        kindMessage
      })
    ).toBe(path.join(root, 'rules'));
    const resolveDirectoryAsFile = () =>
      resolveContainedReadablePath({
        rootDir: root,
        segments: ['rules'],
        kind: 'file',
        escapeMessage,
        kindMessage
      });

    expect(resolveDirectoryAsFile).toThrow(PathKindError);
    expect(resolveDirectoryAsFile).toThrow('wrong kind');
  });
});
