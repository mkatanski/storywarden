import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function discoverInstalledModules(root: URL) {
  const rootPath = fileURLToPath(root);

  return fs
    .readdirSync(rootPath)
    .sort((left, right) => left.localeCompare(right))
    .flatMap((systemId) => {
      const systemPath = path.join(rootPath, systemId);
      if (!fs.statSync(systemPath).isDirectory()) {
        return [];
      }

      return fs
        .readdirSync(systemPath)
        .sort((left, right) => left.localeCompare(right))
        .filter((version) => fs.statSync(path.join(systemPath, version)).isDirectory())
        .map((version) => ({
          id: systemId,
          version,
          rootDir: path.join(systemPath, version)
        }));
    });
}
