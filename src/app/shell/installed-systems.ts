import { toDirectoryUrl } from '#domains/campaign/campaign-files.js';
import type { ShellResponse } from './types.js';
import { promiseTry } from '#shared/promise-try.js';
import { discoverInstalledModules } from '#system-modules/discovery.js';
import { loadSystemModule } from '#system-modules/module-loader.js';

const SYSTEMS_ROOT = new URL('../../../systems/', import.meta.url);

export function getInstalledSystems() {
  return discoverInstalledModules(SYSTEMS_ROOT).map((entry) =>
    loadSystemModule(toDirectoryUrl(entry.rootDir))
  );
}

export function getInstalledSystem(systemModuleId: string, systemModuleVersion: string) {
  const system = getInstalledSystems().find(
    (candidate) => candidate.id === systemModuleId && candidate.version === systemModuleVersion
  );

  if (!system) {
    throw new Error(`Installed system not found: ${systemModuleId}@${systemModuleVersion}`);
  }

  return system;
}

export function listSystems(): Promise<ShellResponse> {
  return promiseTry(() => {
    const systems = getInstalledSystems();

    return {
      output:
        systems.length === 0
          ? 'No installed systems.'
          : systems
              .map(
                (system) =>
                  `${system.displayName} (${system.id}@${system.version}) | default=${system.defaultLocale} | locales=${system.supportedLocales.join(', ')}`
              )
              .join('\n')
    };
  });
}
