// Public entry point for running module authoring examples. Examples are authoring-only:
// module:check validates and runs them, and runtime boot never loads them. Loading and
// validation live in `#system-modules/examples.js`.
export { runModuleExamples } from './examples/runner.js';
