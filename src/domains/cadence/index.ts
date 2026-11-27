// Public API of the cadence domain. Code outside src/domains/cadence/ imports only from here.
// It exports the interfaces and the data types. Until SW-66 adds the cadence modules, it also
// exports as values the classes that src/composition/ constructs, the `Sqlite*` repositories
// included.
export { SqliteCadenceStateRepository } from './cadence-state-repository.js';
export type { CadenceStateRepository } from './cadence-state-repository.js';
export { loadCadenceDefinitions } from './definition-loader.js';
export { SqliteProgressionRepository } from './progression-repository.js';
export type { ProgressionRepository } from './progression-repository.js';
export { CadenceProjector } from './projector.js';
export { CadenceService } from './service.js';
export type { CadenceServiceDeps } from './service.js';
export { cadenceCommandSchema } from './types.js';
export type { CadenceCommand, CadenceDefinitionsDocument, CadenceSnapshot } from './types.js';
