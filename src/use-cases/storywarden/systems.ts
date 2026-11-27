import { toDirectoryUrl } from '#domains/campaign/index.js';
import { createSystemRuntimeSupport } from '#composition/system-runtime-support.js';
import { DEFAULT_SYSTEMS_ROOT } from '#system-modules/module-root.js';
import { discoverInstalledModules } from '#system-modules/discovery.js';
import { loadSystemModule } from '#system-modules/module-loader.js';
import type { SystemSummary } from '../api/views.js';

function getInstalledSystems() {
  return discoverInstalledModules(toDirectoryUrl(DEFAULT_SYSTEMS_ROOT)).map((entry) =>
    loadSystemModule(toDirectoryUrl(entry.rootDir))
  );
}

export function findInstalledSystem(systemModuleId: string, systemModuleVersion: string) {
  return getInstalledSystems().find(
    (candidate) => candidate.id === systemModuleId && candidate.version === systemModuleVersion
  );
}

function getInstalledSystem(systemModuleId: string, systemModuleVersion: string) {
  const system = findInstalledSystem(systemModuleId, systemModuleVersion);

  if (!system) {
    throw new Error(`Installed system not found: ${systemModuleId}@${systemModuleVersion}`);
  }

  return system;
}

export function listSystemSummaries(): SystemSummary[] {
  return getInstalledSystems().map((system) => ({
    id: system.id,
    version: system.version,
    displayName: system.displayName,
    defaultLocale: system.defaultLocale,
    supportedLocales: [...system.supportedLocales]
  }));
}

/**
 * The injected advancement lookup, or else the default one of the campaign's pinned system (none
 * when its system has no advancement provider).
 */
export function resolveAdvancementLookup(
  injected: Record<string, unknown> | undefined,
  campaign: { systemModuleId: string; systemModuleVersion: string }
) {
  return (
    injected ??
    createSystemRuntimeSupport(
      getInstalledSystem(campaign.systemModuleId, campaign.systemModuleVersion)
    ).advancementDerivedStateLookup
  );
}
