import type { GameSystemRegistry, LoadedSystemModule } from '@storywarden/game-systems';
import type { SystemSummary } from '../api/views.types';

/** The installed module whose manifest has this id and version, if any. */
export function findInstalledSystem(
  systems: GameSystemRegistry,
  systemModuleId: string,
  systemModuleVersion: string
) {
  return systems
    .list()
    .find(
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
