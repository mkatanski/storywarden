import { loadCadenceDefinitions } from '../../cadence/definition-loader.js';
import { toErrorMessage } from '../../core/error-message.js';
import { loadNarrativeDefinitions } from '../../narrative-state/definition-loader.js';
import { loadResolutionProfiles } from '../../resolution/profile-loader.js';
import type { ModuleDiagnosticsSink } from '../diagnostics.js';
import type { RawModuleManifest } from './manifest.js';
import { resolveReadableModulePath } from './module-paths.js';

// Each optional definitions section resolves its file first and loads it in a separate step,
// because inspection interleaves cadence and narrative path checks with their loading.
// A loader returns `undefined` when the section is not declared or its path does not resolve,
// and `null` when the file fails to load.

/** Resolves and loads `resolution.profiles`. */
export function loadResolutionSection(manifest: RawModuleManifest, sink: ModuleDiagnosticsSink) {
  const contract = manifest.resolution;
  const resolutionProfiles = contract
    ? resolveReadableModulePath(sink, contract.profiles, 'file', 'resolution.profiles')
    : null;

  if (!resolutionProfiles || !contract) {
    return undefined;
  }

  try {
    return {
      profilesPath: resolutionProfiles,
      profiles: loadResolutionProfiles(resolutionProfiles)
    };
  } catch (error) {
    sink.fileError(
      'module_resolution_invalid',
      `Invalid resolution profiles at ${resolutionProfiles}: ${toErrorMessage(error)}`,
      contract.profiles
    );
    return null;
  }
}

export function resolveCadenceDefinitionsPath(
  manifest: RawModuleManifest,
  sink: ModuleDiagnosticsSink
) {
  return manifest.cadence
    ? resolveReadableModulePath(sink, manifest.cadence.definitions, 'file', 'cadence.definitions')
    : null;
}

export function loadCadenceSection(
  manifest: RawModuleManifest,
  cadenceDefinitions: string | null,
  sink: ModuleDiagnosticsSink
) {
  const contract = manifest.cadence;

  if (!cadenceDefinitions || !contract) {
    return undefined;
  }

  try {
    return {
      definitionsPath: cadenceDefinitions,
      definitions: loadCadenceDefinitions(cadenceDefinitions)
    };
  } catch (error) {
    sink.fileError(
      'module_cadence_invalid',
      `Invalid cadence definitions at ${cadenceDefinitions}: ${toErrorMessage(error)}`,
      contract.definitions
    );
    return null;
  }
}

export function resolveNarrativeDefinitionsPath(
  manifest: RawModuleManifest,
  sink: ModuleDiagnosticsSink
) {
  return manifest.narrative
    ? resolveReadableModulePath(
        sink,
        manifest.narrative.definitions,
        'file',
        'narrative.definitions'
      )
    : null;
}

export function loadNarrativeSection(
  manifest: RawModuleManifest,
  narrativeDefinitions: string | null,
  sink: ModuleDiagnosticsSink
) {
  const contract = manifest.narrative;

  if (!narrativeDefinitions || !contract) {
    return undefined;
  }

  try {
    return {
      definitionsPath: narrativeDefinitions,
      definitions: loadNarrativeDefinitions(narrativeDefinitions)
    };
  } catch (error) {
    sink.fileError(
      'module_narrative_invalid',
      `Invalid narrative definitions at ${narrativeDefinitions}: ${toErrorMessage(error)}`,
      contract.definitions
    );
    return null;
  }
}
