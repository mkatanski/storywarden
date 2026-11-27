import type { AdvancementDerivedStateProviderRegistry } from '#domains/actors/index.js';
import { toDirectoryUrl } from '#domains/campaign/index.js';
import { createSystemRuntimeSupport } from '#composition/index.js';
import {
  DEFAULT_SYSTEMS_ROOT,
  discoverInstalledModules,
  loadPinnedSystemModule,
  loadSystemModule,
  type LoadedSystemModule
} from '#domains/game-system/index.js';
import type { SystemSummary } from '../api/views.js';

type PinnedSystem = { systemModuleId: string; systemModuleVersion: string };

function getInstalledSystems(advancementProviders: AdvancementDerivedStateProviderRegistry) {
  return discoverInstalledModules(toDirectoryUrl(DEFAULT_SYSTEMS_ROOT)).map((entry) =>
    loadSystemModule(toDirectoryUrl(entry.rootDir), advancementProviders)
  );
}

export function findInstalledSystem(
  systemModuleId: string,
  systemModuleVersion: string,
  advancementProviders: AdvancementDerivedStateProviderRegistry
) {
  return getInstalledSystems(advancementProviders).find(
    (candidate) => candidate.id === systemModuleId && candidate.version === systemModuleVersion
  );
}

/**
 * Loads only the installed module a campaign is pinned to. Fails with `Installed system not
 * found: <id>@<version>` when no installed module directory matches the pin.
 */
export function loadInstalledSystem(
  campaign: PinnedSystem,
  advancementProviders: AdvancementDerivedStateProviderRegistry
): LoadedSystemModule {
  const { systemModuleId, systemModuleVersion } = campaign;
  const installed = discoverInstalledModules(toDirectoryUrl(DEFAULT_SYSTEMS_ROOT)).some(
    (entry) => entry.id === systemModuleId && entry.version === systemModuleVersion
  );

  if (!installed) {
    throw new Error(`Installed system not found: ${systemModuleId}@${systemModuleVersion}`);
  }

  return loadPinnedSystemModule(
    DEFAULT_SYSTEMS_ROOT,
    systemModuleId,
    systemModuleVersion,
    advancementProviders
  );
}

export function listSystemSummaries(
  advancementProviders: AdvancementDerivedStateProviderRegistry
): SystemSummary[] {
  return getInstalledSystems(advancementProviders).map((system) => ({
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
  return (
    injected ??
    createSystemRuntimeSupport(loadSystem(), advancementProviders).advancementDerivedStateLookup
  );
}
