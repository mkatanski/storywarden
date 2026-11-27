import {
  createDefaultAdvancementLookup,
  type AdvancementDerivedStateProviderRegistry
} from '#domains/actors/index.js';
import { toDirectoryUrl } from '#domains/campaign/index.js';
import {
  discoverInstalledModules,
  loadPinnedSystemModule,
  loadSystemModule,
  type LoadedSystemModule
} from '#domains/game-system/index.js';
import type { SystemSummary } from '../api/views.js';

type PinnedSystem = { systemModuleId: string; systemModuleVersion: string };

function getInstalledSystems(
  systemsRoot: string,
  advancementProviders: AdvancementDerivedStateProviderRegistry
) {
  return discoverInstalledModules(toDirectoryUrl(systemsRoot)).map((entry) =>
    loadSystemModule(toDirectoryUrl(entry.rootDir), advancementProviders)
  );
}

export function findInstalledSystem(
  systemsRoot: string,
  systemModuleId: string,
  systemModuleVersion: string,
  advancementProviders: AdvancementDerivedStateProviderRegistry
) {
  return getInstalledSystems(systemsRoot, advancementProviders).find(
    (candidate) => candidate.id === systemModuleId && candidate.version === systemModuleVersion
  );
}

/**
 * Loads only the installed module under `systemsRoot` that a campaign is pinned to. Fails with
 * `Installed system not found: <id>@<version>` when no installed module directory matches the pin.
 */
export function loadInstalledSystem(
  systemsRoot: string,
  campaign: PinnedSystem,
  advancementProviders: AdvancementDerivedStateProviderRegistry
): LoadedSystemModule {
  const { systemModuleId, systemModuleVersion } = campaign;
  const installed = discoverInstalledModules(toDirectoryUrl(systemsRoot)).some(
    (entry) => entry.id === systemModuleId && entry.version === systemModuleVersion
  );

  if (!installed) {
    throw new Error(`Installed system not found: ${systemModuleId}@${systemModuleVersion}`);
  }

  return loadPinnedSystemModule(
    systemsRoot,
    systemModuleId,
    systemModuleVersion,
    advancementProviders
  );
}

export function listSystemSummaries(
  systemsRoot: string,
  advancementProviders: AdvancementDerivedStateProviderRegistry
): SystemSummary[] {
  return getInstalledSystems(systemsRoot, advancementProviders).map((system) => ({
    id: system.id,
    version: system.version,
    displayName: system.displayName,
    defaultLocale: system.defaultLocale,
    supportedLocales: [...system.supportedLocales]
  }));
}

/**
 * The injected advancement lookup, or else the default one of the campaign's pinned system (none
 * when its system has no advancement provider). `loadSystem` runs only when nothing is injected.
 */
export function resolveAdvancementLookup(
  injected: Record<string, unknown> | undefined,
  loadSystem: () => LoadedSystemModule,
  advancementProviders: AdvancementDerivedStateProviderRegistry
) {
  return injected ?? createDefaultAdvancementLookup(loadSystem(), advancementProviders);
}
