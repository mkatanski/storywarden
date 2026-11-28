// Public API of the audit library. Code outside libs/audit/ imports only from here.
// It exports the module, the interfaces and data types, and pure functions. Only the module
// constructs the `Sqlite*` classes, so they are not exported; specs import them from the `testing`
// entry point.
export { AuditModule } from './audit.module';
export type { EventLog } from './infrastructure/persistence/sqlite-event-log.repository';
export { buildTurnExplanationDossier } from './domain/turn-explanation-dossier';
export type {
  CreateExplanationInput,
  ExplanationRepository
} from './infrastructure/persistence/sqlite-explanation.repository';
export { collectOwnerAuditEntries } from './domain/owner-audit';
export type {
  CompleteTurnInput,
  FailTurnInput,
  RecordGmResponseEventIdInput,
  StartedTurn,
  StartTurnInput,
  TurnRecord,
  TurnRepository
} from './infrastructure/persistence/sqlite-turn.repository';
export type {
  AuditEventEntry,
  EventMetadata,
  OwnerAuditEntry,
  TurnExplanationDossier
} from './domain/audit.types';
