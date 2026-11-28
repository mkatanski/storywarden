import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { InstalledModuleFolder } from '../application/ports/module-inspector.port';

/** The module folders `<id>/<version>/` under `root`, sorted by id and then version. */
export function discoverInstalledModules(root: URL): InstalledModuleFolder[] {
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
