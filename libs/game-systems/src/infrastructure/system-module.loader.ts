import { pathToFileURL } from 'node:url';
import type { AdvancementDerivedStateProviderRegistry } from '#domains/actors/index.js';
import type { LoadedSystemModule } from './types.js';
import { formatModuleDiagnostics, hasModuleErrors } from './diagnostics.js';
import { resolveContainedPath } from './module-root.js';
import { inspectSystemModule } from './validation.js';

export function loadSystemModule(
  root: URL,
  advancementProviders: AdvancementDerivedStateProviderRegistry
): LoadedSystemModule {
  const inspection = inspectSystemModule(root, advancementProviders);

  if (hasModuleErrors(inspection.diagnostics) || !inspection.module) {
    throw new Error(
      inspection.diagnostics.length > 0
        ? formatModuleDiagnostics(inspection.diagnostics)
        : 'Module validation failed without diagnostics'
    );
  }

  return inspection.module;
}

/** Loads the module a campaign is pinned to, refusing ids or versions that escape `systemsRoot`. */
export function loadPinnedSystemModule(
  systemsRoot: string,
  systemModuleId: string,
  systemModuleVersion: string,
  advancementProviders: AdvancementDerivedStateProviderRegistry
): LoadedSystemModule {
  return loadSystemModule(
    pathToFileURL(resolveContainedPath(systemsRoot, systemModuleId, systemModuleVersion)),
    advancementProviders
  );
}
