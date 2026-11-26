import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertLexicallyContained,
  resolveContainedRealPath
} from '../filesystem/contained-path.js';

/** The bundled `systems/` directory, with a trailing separator. */
export const DEFAULT_SYSTEMS_ROOT = fileURLToPath(new URL('../../systems/', import.meta.url));

function escapesSystemsRootError(rootDir: string, segments: string[]) {
  return new Error(
    `Resolved module root path "${path.join(...segments)}" escapes systems root "${rootDir}"`
  );
}

/**
 * The lexical half of `resolveContainedPath`: rejects segments that climb out of `rootDir`.
 * Reads only `rootDir` from disk, so the target does not have to exist.
 */
export function assertContainedSegments(rootDir: string, ...segments: string[]): void {
  assertLexicallyContained({
    rootDir,
    segments,
    escapeError: () => escapesSystemsRootError(rootDir, segments)
  });
}

export function resolveContainedPath(rootDir: string, ...segments: string[]) {
  return resolveContainedRealPath({
    rootDir,
    segments,
    escapeError: () => escapesSystemsRootError(rootDir, segments)
  });
}
