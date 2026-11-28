// Public API of the game-systems library. Code outside libs/game-systems/ imports only from here.
// It exports the data types and pure functions, the diagnostics sink class, the module checker, the
// loading and validation of authoring examples, and the built-in advancement providers.
export {
  ModuleDiagnosticsSink,
  createModuleDiagnostic,
  formatModuleDiagnostics,
  hasModuleErrors
} from './domain/module-diagnostics';
export type { ModuleDiagnostic, ModuleDiagnosticIdentity } from './domain/module-diagnostics';
export { discoverInstalledModules } from './infrastructure/module-discovery';
export { loadPinnedSystemModule, loadSystemModule } from './infrastructure/system-module.loader';
export { assertContainedSegments } from './infrastructure/module-root';
export type { LoadedSystemModule } from './application/system-module.types';
export { inspectSystemModule } from './infrastructure/system-module-inspection';
export type { SystemModuleInspection } from './infrastructure/system-module-inspection';
export { resolveOptionalReadableModulePath } from './infrastructure/system-module-inspection/module-paths';
export {
  loadModuleExampleEntries,
  loadModuleExamples
} from './application/authoring/examples/loading';
export { validateLoadedModuleExamples } from './application/authoring/examples/module-examples';
export type { ModuleExample } from './application/authoring/examples/schemas';
export type {
  ExampleKind,
  ExampleOfKind,
  ModuleExampleEntry,
  ModuleExampleRunResult
} from './application/authoring/examples/types';
export { validateModuleExamples } from './application/authoring/examples/validation';
export { checkInstalledModules, parseModuleTarget } from './application/authoring/module-check';
export { builtInAdvancementProviders } from './infrastructure/built-in-advancement-providers';
