import type { AdvancementDerivedStateProviderRegistry } from '@storywarden/characters';
import type { ModuleDiagnostic, ModuleDiagnosticsSink } from '../../domain/module-diagnostics';
import type { LoadedSystemModule } from '../system-module.types';

/** A module folder under a systems root: `<id>/<version>/`. */
export type InstalledModuleFolder = {
  id: string;
  version: string;
  rootDir: string;
};

/** What validating a module folder found, and the module when it found no error. */
export type SystemModuleInspection = {
  rootDir: string;
  diagnostics: ModuleDiagnostic[];
  module?: LoadedSystemModule;
};

/**
 * Reads system module folders for the authoring checker: which modules are installed, what
 * validating one finds, and where its optional `examples/` folder is. game-systems implements it
 * on the filesystem, with the same validation runtime boot uses.
 */
export abstract class ModuleInspector {
  /** The module folders under `systemsRoot`, sorted by id and then version. */
  abstract discover(systemsRoot: URL): InstalledModuleFolder[];
  /**
   * Validates the module at `root` and builds it when validation finds no error. A module may name
   * only an advancement provider that `advancementProviders` has.
   */
  abstract inspect(
    root: URL,
    advancementProviders: AdvancementDerivedStateProviderRegistry
  ): SystemModuleInspection;
  /**
   * The `examples/` folder of the module `sink` reports for, or `null` when it has none. A folder
   * that escapes the module or cannot be read becomes a diagnostic in `sink`.
   */
  abstract resolveExamplesDir(sink: ModuleDiagnosticsSink): string | null;
}
