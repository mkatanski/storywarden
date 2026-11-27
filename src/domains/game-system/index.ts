// Public API of the game-system domain. Code outside src/domains/game-system/ imports only from here.
export {
  builtInAdvancementDerivedStateProviders,
  resolveAdvancementDerivedStateProvider
} from './advancement-providers/provider-registry.js';
export {
  createModuleDiagnostic,
  createModuleDiagnosticsSink,
  formatModuleDiagnostics,
  hasModuleErrors
} from './diagnostics.js';
export type { ModuleDiagnostic, ModuleDiagnosticIdentity } from './diagnostics.js';
export { discoverInstalledModules } from './discovery.js';
export { loadPinnedSystemModule, loadSystemModule } from './module-loader.js';
export { DEFAULT_SYSTEMS_ROOT, assertContainedSegments } from './module-root.js';
export type { LoadedSystemModule } from './types.js';
export { inspectSystemModule } from './validation.js';
export type { SystemModuleInspection } from './validation.js';
export { resolveOptionalReadableModulePath } from './validation/module-paths.js';
