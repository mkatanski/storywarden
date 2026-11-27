// Public API of the game-system domain. Code outside src/domains/game-system/ imports only from here.
export {
  builtInAdvancementDerivedStateProviders,
  resolveAdvancementDerivedStateProvider
} from './advancement-providers/provider-registry.js';
export { createModuleDiagnostic, formatModuleDiagnostics, hasModuleErrors } from './diagnostics.js';
export type { ModuleDiagnostic } from './diagnostics.js';
export { discoverInstalledModules } from './discovery.js';
export { loadModuleExamples } from './examples/loading.js';
export type { ModuleExample } from './examples/schemas.js';
export type { ExampleKind, ExampleOfKind, ModuleExampleRunResult } from './examples/types.js';
export { loadPinnedSystemModule, loadSystemModule } from './module-loader.js';
export { DEFAULT_SYSTEMS_ROOT, assertContainedSegments } from './module-root.js';
export type { LoadedSystemModule } from './types.js';
export { inspectSystemModule } from './validation.js';
export type { SystemModuleInspection } from './validation.js';
