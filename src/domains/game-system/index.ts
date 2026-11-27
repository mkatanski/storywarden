// Public API of the game-system domain. Code outside src/domains/game-system/ imports only from here.
// It exports the diagnostics sink class as a type next to its migration wrapper, the data types,
// and pure functions.
export {
  createModuleDiagnostic,
  createModuleDiagnosticsSink,
  formatModuleDiagnostics,
  hasModuleErrors
} from './diagnostics.js';
export type {
  ModuleDiagnostic,
  ModuleDiagnosticIdentity,
  ModuleDiagnosticsSink
} from './diagnostics.js';
export { discoverInstalledModules } from './discovery.js';
export { loadPinnedSystemModule, loadSystemModule } from './module-loader.js';
export { DEFAULT_SYSTEMS_ROOT, assertContainedSegments } from './module-root.js';
export type { LoadedSystemModule } from './types.js';
export { inspectSystemModule } from './validation.js';
export type { SystemModuleInspection } from './validation.js';
export { resolveOptionalReadableModulePath } from './validation/module-paths.js';
