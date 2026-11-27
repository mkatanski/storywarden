// Public entry point for module authoring examples: loading, validation and running. Examples are
// authoring-only: module:check validates them and the example harness runs them. They live here,
// outside the game-system domain, so runtime boot has no code path that could load them.
export type { ModuleExample } from './examples/schemas.js';
export type { ModuleExampleEntry, ModuleExampleRunResult } from './examples/types.js';
export { loadModuleExampleEntries, loadModuleExamples } from './examples/loading.js';
export { validateLoadedModuleExamples } from './examples/module-examples.js';
export { validateModuleExamples } from './examples/validation.js';
export { runModuleExamples } from './examples/runner.js';
