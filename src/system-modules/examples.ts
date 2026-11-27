// Public entry point for module authoring examples. Examples are authoring-only:
// module:check validates and runs them, and runtime boot never loads them.
export type { ModuleExample } from './examples/schemas.js';
export type { ModuleExampleEntry, ModuleExampleRunResult } from './examples/types.js';
export { loadModuleExampleEntries, loadModuleExamples } from './examples/loading.js';
export { validateModuleExamples } from './examples/validation.js';
export { runModuleExamples } from '#module-authoring/examples/runner.js';
