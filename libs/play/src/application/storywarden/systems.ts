import type { GameSystemRegistry, LoadedSystemModule } from '@storywarden/game-systems';
import type { SystemModulePin } from '@storywarden/shared/domain';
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

/**
 * The installed module a campaign is pinned to. Fails with
 * `Installed system not found: <id>@<version>` when no installed module directory matches the pin.
 */
export function loadInstalledSystem(
  systems: GameSystemRegistry,
  campaign: SystemModulePin
): LoadedSystemModule {
  const { systemModuleId, systemModuleVersion } = campaign;
  const installed = systems
    .installed()
    .some(
      (pin) =>
        pin.systemModuleId === systemModuleId && pin.systemModuleVersion === systemModuleVersion
    );

  if (!installed) {
    throw new Error(`Installed system not found: ${systemModuleId}@${systemModuleVersion}`);
  }

  return systems.get({ systemModuleId, systemModuleVersion });
}

export function listSystemSummaries(systems: GameSystemRegistry): SystemSummary[] {
  return systems.list().map((system) => ({
    id: system.id,
    version: system.version,
    displayName: system.displayName,
    defaultLocale: system.defaultLocale,
    supportedLocales: [...system.supportedLocales]
  }));
}
