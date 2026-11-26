import fs from 'node:fs';
import path from 'node:path';

/**
 * True when `candidatePath` is `rootPath` itself or lies below it. Purely lexical, so resolve
 * both paths the same way first (both real paths, or both `path.resolve`d).
 *
 * Any relative path that starts with `..` counts as outside, including a child literally named
 * `..something`.
 */
export function isPathInside(rootPath: string, candidatePath: string): boolean {
  const relativePath = path.relative(rootPath, candidatePath);

  return !relativePath.startsWith('..') && !path.isAbsolute(relativePath);
}

/** A path leaves the directory it must stay inside. */
export class PathEscapeError extends Error {
  override name = 'PathEscapeError';
}

/** A path resolves to a file where a directory is required, or the other way round. */
export class PathKindError extends Error {
  override name = 'PathKindError';
}

/** A path does not resolve to anything. `cause` holds the filesystem error. */
export class PathMissingError extends Error {
  override name = 'PathMissingError';
}

export type ContainedPathInput = {
  /** The directory the path must stay inside. It must exist: its real path is the boundary. */
  rootDir: string;
  /** Resolved against `baseDir` with `path.resolve`, so an absolute segment restarts the path. */
  segments: readonly string[];
  /** Where relative segments start. Defaults to the real path of `rootDir`. */
  baseDir?: string;
  /** Message of the `PathEscapeError` thrown when the path leaves `rootDir`. */
  escapeMessage: string;
};

/**
 * Rejects segments that climb out of `rootDir` (`..`, an absolute path elsewhere) without
 * reading the target, so the target does not have to exist. Returns the real path of the root
 * and the lexically resolved target.
 */
export function assertLexicallyContained(input: ContainedPathInput) {
  const rootRealPath = fs.realpathSync(input.rootDir);
  const absolutePath = path.resolve(input.baseDir ?? rootRealPath, ...input.segments);

  if (!isPathInside(rootRealPath, absolutePath)) {
    throw new PathEscapeError(input.escapeMessage);
  }

  return { rootRealPath, absolutePath };
}

/**
 * Resolves `segments` inside `rootDir` and returns the real path of the target. Rejects a path
 * that climbs out of the root lexically, and one whose real path leaves the root through a
 * symlink. When the target does not resolve it throws the `fs.realpathSync` error (with its
 * Node `code`), or a `PathMissingError` with `missingMessage` when one is given.
 */
export function resolveContainedRealPath(
  input: ContainedPathInput & { missingMessage?: string }
): string {
  const { rootRealPath, absolutePath } = assertLexicallyContained(input);
  let realPath: string;

  try {
    realPath = fs.realpathSync(absolutePath);
  } catch (error) {
    if (input.missingMessage === undefined) {
      throw error;
    }

    throw new PathMissingError(input.missingMessage, { cause: error });
  }

  if (!isPathInside(rootRealPath, realPath)) {
    throw new PathEscapeError(input.escapeMessage);
  }

  return realPath;
}

/**
 * `resolveContainedRealPath` for a path that must be a readable file or directory. Throws a
 * `PathKindError` with `kindMessage` when the target is the other kind, and the `fs.accessSync`
 * error (`EACCES`) when it is not readable.
 */
export function resolveContainedReadablePath(
  input: ContainedPathInput & {
    kind: 'file' | 'directory';
    kindMessage: string;
    missingMessage?: string;
  }
): string {
  const realPath = resolveContainedRealPath(input);
  const stats = fs.statSync(realPath);

  if (input.kind === 'file' ? !stats.isFile() : !stats.isDirectory()) {
    throw new PathKindError(input.kindMessage);
  }

  fs.accessSync(realPath, fs.constants.R_OK);

  return realPath;
}
