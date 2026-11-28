import { Injectable } from '@nestjs/common';
import type { AdvancementDerivedStateProviderRegistry } from '@storywarden/characters';
import type { ModuleDiagnosticsSink } from '../domain/module-diagnostics';
import {
  ModuleInspector,
  type InstalledModuleFolder,
  type SystemModuleInspection
} from '../application/ports/module-inspector.port';
import { discoverInstalledModules } from './module-discovery';
import { inspectSystemModule } from './system-module-inspection';
import { resolveOptionalReadableModulePath } from './system-module-inspection/module-paths';

/** The module inspector on the filesystem: discovery, validation and paths of module folders. */
@Injectable()
export class FileSystemModuleInspector extends ModuleInspector {
  override discover(systemsRoot: URL): InstalledModuleFolder[] {
    return discoverInstalledModules(systemsRoot);
  }

  override inspect(
    root: URL,
    advancementProviders: AdvancementDerivedStateProviderRegistry
  ): SystemModuleInspection {
    return inspectSystemModule(root, advancementProviders);
  }

  override resolveExamplesDir(sink: ModuleDiagnosticsSink): string | null {
    return resolveOptionalReadableModulePath(sink, 'examples', 'directory', 'examples');
  }
}
