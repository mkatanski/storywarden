// Public API of the game-systems library. Code outside libs/game-systems/ imports only from here.
// It exports the module and its providers (the systems root it was configured with, the built-in
// advancement providers, the registry of the installed modules, and the module inspector port),
// the queries other projects dispatch, the adapters that serve other contexts' system sources and
// characters' rules lookups from the registry, which the application binds, the data types and
// pure functions, the diagnostics sink class, the module target parser, and the loading and
// validation of authoring examples. The runtime loads modules only through the registry, so the
// loader functions are not exported here; specs import them from the `testing` entry point.
export { GameSystemsModule } from './game-systems.module';
export type { GameSystemsModuleOptions } from './game-systems.module';
export { GameSystemsOptions } from './application/game-systems-options';
export { BuiltInAdvancementProviders } from './infrastructure/built-in-advancement-providers';
export { GameSystemRegistry } from './infrastructure/game-system-registry';
export { CheckModulesQuery } from './application/queries/check-modules.query';
export { GetSystemModuleQuery } from './application/queries/get-system-module.query';
export { ListInstalledSystemsQuery } from './application/queries/list-installed-systems.query';
export { RegistryCharacterRulesLookups } from './infrastructure/system-sources/registry-character-rules-lookups';
export { RegistryCharactersSystemSource } from './infrastructure/system-sources/registry-characters-system-source';
export { RegistryChecksSystemSource } from './infrastructure/system-sources/registry-checks-system-source';
export { RegistryCombatSystemSource } from './infrastructure/system-sources/registry-combat-system-source';
export { RegistryNarrativeSystemSource } from './infrastructure/system-sources/registry-narrative-system-source';
export { RegistryRulesSystemSource } from './infrastructure/system-sources/registry-rules-system-source';
export {
  ModuleInspector,
  type InstalledModuleFolder,
  type SystemModuleInspection
} from './application/ports/module-inspector.port';
export {
  ModuleDiagnosticsSink,
  createModuleDiagnostic,
  formatModuleDiagnostics,
  hasModuleErrors
} from './domain/module-diagnostics';
export type { ModuleDiagnostic, ModuleDiagnosticIdentity } from './domain/module-diagnostics';
export { assertContainedSegments } from './infrastructure/module-root';
export type { LoadedSystemModule } from './application/system-module.types';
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
export { parseModuleTarget } from './application/authoring/module-check';
export type { ModuleCheckRun, ModuleTarget } from './application/authoring/module-check';
