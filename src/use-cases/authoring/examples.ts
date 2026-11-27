// Public entry point for running module authoring examples. Examples are authoring-only:
// module:check validates and runs them, and runtime boot never loads them. Loading and
// validation live in the game-system domain (`src/domains/game-system/examples.ts`).
export { runModuleExamples } from './examples/runner.js';
