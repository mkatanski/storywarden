// Public API of the combat library. Code outside libs/combat/ imports only from here.
// It exports the modules, the interfaces, the port and the data types, the service classes as
// types, and the tool class that play's tools module builds. Only the modules construct the other
// classes, so no `Sqlite*` class is exported; specs import them from the `testing` entry point.
export { CadenceModule } from './combat.module';
export { CadenceSessionModule } from './combat-session.module';
export type { CadenceSessionModuleDeps, CadenceSessionScope } from './combat-session.module';
export type { CombatStateRepository } from './infrastructure/persistence/sqlite-combat-state.repository';
export type { CombatantRemover } from './application/combatant-remover';
export { loadCombatDefinitions } from './infrastructure/combat-definitions.loader';
export type { CombatSystem } from './application/ports/combat-system-source.port';
export type { ProgressionRepository } from './infrastructure/persistence/sqlite-progression.repository';
export type { CombatProjector } from './application/combat-projector';
export type { CombatService, CombatServiceDeps } from './application/combat.service';
export { combatCommandSchema } from './domain/combat.types';
export type {
  CombatCommand,
  CombatDefinitionsDocument,
  CombatSnapshot
} from './domain/combat.types';
export { CombatTools } from './presenters/mcp/combat.tools';
