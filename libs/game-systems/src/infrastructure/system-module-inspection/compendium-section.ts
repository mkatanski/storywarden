import { toErrorMessage } from '@storywarden/shared/util';
import { loadCompendiumBundle } from '@storywarden/rules';
import type { ModuleDiagnosticsSink } from '../../domain/module-diagnostics';
import type { ModuleManifest } from '../../application/system-module.types';
import { resolveReadableModulePath } from './module-paths';

type CompendiumContract = NonNullable<ModuleManifest['compendium']>;

type ResolvedRecordFile = { relativePath: string; path: string };

/** Resolves every compendium file; returns `null` when any of them fails to resolve. */
function resolveCompendiumPaths(contract: CompendiumContract, sink: ModuleDiagnosticsSink) {
  const definitionsPath = resolveReadableModulePath(
    sink,
    contract.definitions,
    'file',
    'compendium.definitions',
    'module_compendium_invalid'
  );
  const sourcesPath = resolveReadableModulePath(
    sink,
    contract.sources,
    'file',
    'compendium.sources',
    'module_compendium_invalid'
  );
  const recordPaths = contract.records
    .map((recordPath, index) => ({
      relativePath: recordPath,
      path: resolveReadableModulePath(
        sink,
        recordPath,
        'file',
        `compendium.records[${index}]`,
        'module_compendium_invalid'
      )
    }))
    .filter((recordFile): recordFile is ResolvedRecordFile => recordFile.path !== null);
  const recipePath = resolveReadableModulePath(
    sink,
    contract.recipes,
    'file',
    'compendium.recipes',
    'module_compendium_invalid'
  );

  if (
    !definitionsPath ||
    !sourcesPath ||
    recordPaths.length !== contract.records.length ||
    !recipePath
  ) {
    return null;
  }

  return { definitionsPath, sourcesPath, recordPaths, recipePath };
}

function reportCompendiumBundleInvalid(
  sink: ModuleDiagnosticsSink,
  contract: CompendiumContract,
  error: unknown
) {
  sink.error({
    code: 'module_compendium_invalid',
    message: `Invalid compendium bundle: ${toErrorMessage(error)}`,
    file: 'module.yaml',
    path: 'compendium',
    related: [
      {
        file: contract.definitions,
        message: 'Compendium definitions are declared here'
      },
      {
        file: contract.sources,
        message: 'Compendium sources are declared here'
      },
      ...contract.records.map((recordFile) => ({
        file: recordFile,
        message: 'Compendium records are declared here'
      })),
      {
        file: contract.recipes,
        message: 'Compendium recipes are declared here'
      }
    ]
  });
}

/**
 * Resolves and loads the `compendium` block. Returns `undefined` when it is not declared and
 * `null` when a file fails to resolve or the bundle fails to load.
 */
export function loadCompendiumSection(manifest: ModuleManifest, sink: ModuleDiagnosticsSink) {
  const contract = manifest.compendium;

  if (!contract) {
    return undefined;
  }

  const paths = resolveCompendiumPaths(contract, sink);

  if (!paths) {
    return null;
  }

  const { definitionsPath, sourcesPath, recordPaths, recipePath } = paths;

  try {
    return {
      definitionsPath,
      sourcesPath,
      recordPaths: recordPaths.map((recordFile) => recordFile.path),
      recipePath,
      ...loadCompendiumBundle({
        rootDir: sink.identity.rootDir,
        definitionsPath,
        sourcesPath,
        recordFiles: recordPaths,
        recipesPath: recipePath
      })
    };
  } catch (error) {
    reportCompendiumBundleInvalid(sink, contract, error);
    return null;
  }
}
