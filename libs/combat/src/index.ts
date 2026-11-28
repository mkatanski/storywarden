// Public API of the combat library. Code outside libs/combat/ imports only from here.
// It exports the modules, the interfaces, the port and the data types, the service classes as
// types, and the tool class that play's tools module builds. Only the modules construct the other
// classes, so no `Sqlite*` class is exported; specs import them from the `testing` entry point.
export { CadenceModule } from './combat.module';
export { CadenceSessionModule } from './combat-session.module';
export type { CadenceSessionModuleDeps, CadenceSessionScope } from './combat-session.module';
export type { CadenceStateRepository } from './infrastructure/persistence/sqlite-combat-state.repository';
export type { CombatantRemover } from './application/combatant-remover';
export { loadCadenceDefinitions } from './infrastructure/combat-definitions.loader';
export type { CadenceSystem } from './application/ports/combat-system-source.port';
export type { ProgressionRepository } from './infrastructure/persistence/sqlite-progression.repository';
export type { CadenceProjector } from './application/combat-projector';
export type { CadenceService, CadenceServiceDeps } from './application/combat.service';
export { cadenceCommandSchema } from './domain/combat.types';
export type {
  CadenceCommand,
  CadenceDefinitionsDocument,
  CadenceSnapshot
} from './domain/combat.types';
export { CadenceTools } from './presenters/mcp/combat.tools';
