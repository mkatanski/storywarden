import type { LoadedSystemModule } from '@storywarden/game-systems';
import type { SystemSummary } from '../api/views.types';

/** The module among `systems` whose manifest has this id and version, if any. */
export function findInstalledSystem(
  systems: LoadedSystemModule[],
  systemModuleId: string,
  systemModuleVersion: string
) {
  return systems.find(
    (candidate) => candidate.id === systemModuleId && candidate.version === systemModuleVersion
  );
}

/** What the facade shows of each installed module. */
export function toSystemSummaries(systems: LoadedSystemModule[]): SystemSummary[] {
  return systems.map((system) => ({
    id: system.id,
    version: system.version,
    displayName: system.displayName,
    defaultLocale: system.defaultLocale,
    supportedLocales: [...system.supportedLocales]
  }));
}
