import fs from 'node:fs';
import path from 'node:path';

export function resolveContainedPath(rootDir: string, ...segments: string[]) {
  const rootRealPath = fs.realpathSync(rootDir);
  const absolutePath = path.resolve(rootRealPath, ...segments);
  const lexicalRelativePath = path.relative(rootRealPath, absolutePath);

  if (
    lexicalRelativePath.startsWith('..') ||
    path.isAbsolute(lexicalRelativePath)
  ) {
    throw new Error(
      `Resolved module root path "${path.join(...segments)}" escapes systems root "${rootDir}"`
    );
  }

  const resolvedPath = fs.realpathSync(absolutePath);
  const relativeToRoot = path.relative(rootRealPath, resolvedPath);

  if (relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) {
    throw new Error(
      `Resolved module root path "${path.join(...segments)}" escapes systems root "${rootDir}"`
    );
  }

  return resolvedPath;
}
