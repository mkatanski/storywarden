// Public entry point for the static module authoring example API: loading and validation.
// Examples are authoring-only: module:check validates and runs them, and runtime boot never
// loads them. The example runner lives in `#module-authoring/examples.js`.
export type { ModuleExample } from './examples/schemas.js';
export type { ModuleExampleEntry, ModuleExampleRunResult } from './examples/types.js';
export { loadModuleExampleEntries, loadModuleExamples } from './examples/loading.js';
export { validateModuleExamples } from './examples/validation.js';
