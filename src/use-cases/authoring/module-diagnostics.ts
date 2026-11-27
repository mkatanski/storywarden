// The game-system diagnostics that `module:check` reports with, re-exported so the module-check
// app never imports a domain.
export { createModuleDiagnostic, formatModuleDiagnostics } from '#domains/game-system/index.js';
export type { ModuleDiagnostic } from '#domains/game-system/index.js';
