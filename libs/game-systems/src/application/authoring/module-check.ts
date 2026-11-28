import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AdvancementDerivedStateProviderRegistry } from '@storywarden/characters';
import { discoverInstalledModules } from '../../infrastructure/module-discovery';
import {
  formatModuleDiagnostics,
  hasModuleErrors,
  type ModuleDiagnostic
} from '../../domain/module-diagnostics';
import {
  inspectSystemModule,
  type SystemModuleInspection
} from '../../infrastructure/system-module-inspection';
import { assertSafePathSegment } from '@storywarden/core/filesystem';
import { builtInAdvancementProviders } from '../../infrastructure/built-in-advancement-providers';
import { validateLoadedModuleExamples } from './examples/module-examples';

export type ModuleTarget = {
  id: string;
  version?: string;
};

export function parseModuleTarget(input: string): ModuleTarget {
  const separatorIndex = input.lastIndexOf('@');

  if (separatorIndex === -1) {
    return {
      id: assertSafePathSegment(input, 'moduleId')
    };
  }

  if (separatorIndex === 0 || separatorIndex === input.length - 1) {
    throw new Error('Module target must be in the form <system-id>[@<version>]');
  }

  const id = input.slice(0, separatorIndex);
  const version = input.slice(separatorIndex + 1);

  return {
    id: assertSafePathSegment(id, 'moduleId'),
    version: assertSafePathSegment(version, 'moduleVersion')
  };
}

/**
 * Inspects a module the way runtime boot loads it, against a provider registry (by default the
 * built-in one), then validates its authoring-only examples. A provider id the registry lacks is an
 * error. Examples are checked only for a module that loaded: when a section fails, the check
 * reports that failure and skips the examples. Example errors withhold the module, as section
 * errors do.
 */
export function checkSystemModuleRoot(
  root: URL,
  advancementProviders: AdvancementDerivedStateProviderRegistry = builtInAdvancementProviders
): SystemModuleInspection {
  const inspection = inspectSystemModule(root, advancementProviders);

  if (!inspection.module) {
    return inspection;
  }

  const exampleDiagnostics = validateLoadedModuleExamples(inspection.module);
  const diagnostics = [...inspection.diagnostics, ...exampleDiagnostics];

  return hasModuleErrors(exampleDiagnostics)
    ? { rootDir: inspection.rootDir, diagnostics }
    : { ...inspection, diagnostics };
}

export type CheckedInstalledModule = SystemModuleInspection & {
  id: string;
  version: string;
  rootDir: string;
};

export type ModuleCheckRun = {
  modules: CheckedInstalledModule[];
  diagnostics: ModuleDiagnostic[];
  hasErrors: boolean;
};

function moduleMatchesTarget(module: { id: string; version: string }, target?: ModuleTarget) {
  if (!target) {
    return true;
  }

  if (module.id !== target.id) {
    return false;
  }

  if (target.version && module.version !== target.version) {
    return false;
  }

  return true;
}

/**
 * Checks the installed modules under `systemsRoot` against one provider registry, by default the
 * built-in one.
 */
export function checkInstalledModules(input: {
  systemsRoot: URL;
  target?: ModuleTarget;
  advancementProviders?: AdvancementDerivedStateProviderRegistry;
}): ModuleCheckRun {
  const { systemsRoot } = input;
  const advancementProviders = input.advancementProviders ?? builtInAdvancementProviders;
  const discoveredModules = discoverInstalledModules(systemsRoot).filter((module) =>
    moduleMatchesTarget(module, input.target)
  );
  const modules = discoveredModules.map((module) => {
    const result = checkSystemModuleRoot(
      pathToFileURL(`${module.rootDir}${path.sep}`),
      advancementProviders
    );

    return {
      ...result,
      id: module.id,
      version: module.version,
      rootDir: module.rootDir
    };
  });

  const diagnostics = modules.flatMap((module) => module.diagnostics);

  if (input.target && modules.length === 0) {
    diagnostics.push({
      severity: 'error',
      code: 'module_not_found',
      message: `No installed module matched ${input.target.version ? `${input.target.id}@${input.target.version}` : input.target.id}`,
      moduleId: input.target.id,
      moduleVersion: input.target.version
    });
  }

  return {
    modules,
    diagnostics,
    hasErrors: hasModuleErrors(diagnostics)
  };
}

export function formatModuleCheckRun(input: ModuleCheckRun) {
  if (!input.hasErrors) {
    return input.modules.length > 0
      ? `OK ${input.modules.map((module) => `${module.id}@${module.version}`).join(', ')}`
      : 'OK';
  }

  return formatModuleDiagnostics(input.diagnostics);
}
