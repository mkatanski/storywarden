import path from 'node:path';
import {
  assertLexicallyContained,
  resolveContainedRealPath
} from '#infra/filesystem/contained-path.js';

function escapesSystemsRootMessage(rootDir: string, segments: string[]) {
  return `Resolved module root path "${path.join(...segments)}" escapes systems root "${rootDir}"`;
}

/**
 * The lexical half of `resolveContainedPath`: rejects segments that climb out of `rootDir`.
 * Reads only `rootDir` from disk, so the target does not have to exist.
 */
export function assertContainedSegments(rootDir: string, ...segments: string[]): void {
  assertLexicallyContained({
    rootDir,
    segments,
    escapeMessage: escapesSystemsRootMessage(rootDir, segments)
  });
}

export function resolveContainedPath(rootDir: string, ...segments: string[]) {
  return resolveContainedRealPath({
    rootDir,
    segments,
    escapeMessage: escapesSystemsRootMessage(rootDir, segments)
  });
}
