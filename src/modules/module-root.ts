import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The bundled `systems/` directory, with a trailing separator. */
export const DEFAULT_SYSTEMS_ROOT = fileURLToPath(new URL('../../systems/', import.meta.url));

function escapesSystemsRootError(rootDir: string, segments: string[]) {
  return new Error(
    `Resolved module root path "${path.join(...segments)}" escapes systems root "${rootDir}"`
  );
}

function isOutside(rootRealPath: string, candidatePath: string) {
  const relativePath = path.relative(rootRealPath, candidatePath);

  return relativePath.startsWith('..') || path.isAbsolute(relativePath);
}

/**
 * The lexical half of `resolveContainedPath`: rejects segments that climb out of `rootDir`.
 * Reads only `rootDir` from disk, so the target does not have to exist.
 */
export function assertContainedSegments(rootDir: string, ...segments: string[]): void {
  const rootRealPath = fs.realpathSync(rootDir);

  if (isOutside(rootRealPath, path.resolve(rootRealPath, ...segments))) {
    throw escapesSystemsRootError(rootDir, segments);
  }
}

export function resolveContainedPath(rootDir: string, ...segments: string[]) {
  assertContainedSegments(rootDir, ...segments);

  const rootRealPath = fs.realpathSync(rootDir);
  const resolvedPath = fs.realpathSync(path.resolve(rootRealPath, ...segments));

  if (isOutside(rootRealPath, resolvedPath)) {
    throw escapesSystemsRootError(rootDir, segments);
  }

  return resolvedPath;
}
