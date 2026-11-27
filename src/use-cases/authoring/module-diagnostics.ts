// The game-system diagnostics and the bundled systems root that `module:check` reports with,
// re-exported so the module-check app never imports a domain.
export {
  DEFAULT_SYSTEMS_ROOT,
  createModuleDiagnostic,
  formatModuleDiagnostics
} from '#domains/game-system/index.js';
export type { ModuleDiagnostic } from '#domains/game-system/index.js';
