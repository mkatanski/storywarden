// Public API of the cadence domain. Code outside src/domains/cadence/ imports only from here.
// It exports the modules, the interfaces, the port and the data types, and the service classes as
// types. Only the modules construct the classes, so no `Sqlite*` class is exported.
export { CadenceModule } from './cadence-module.js';
export { CadenceSessionModule } from './cadence-session-module.js';
export type { CadenceSessionModuleDeps, CadenceSessionScope } from './cadence-session-module.js';
export type { CadenceStateRepository } from './cadence-state-repository.js';
export type { CombatantRemover } from './combatant-remover.js';
export { loadCadenceDefinitions } from './definition-loader.js';
export type { CadenceSystem } from './ports.js';
export type { ProgressionRepository } from './progression-repository.js';
export type { CadenceProjector } from './projector.js';
export type { CadenceService, CadenceServiceDeps } from './service.js';
export { cadenceCommandSchema } from './types.js';
export type { CadenceCommand, CadenceDefinitionsDocument, CadenceSnapshot } from './types.js';
