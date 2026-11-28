// Public API of the audit library. Code outside libs/audit/ imports only from here.
// It exports the module, its ports (the injection tokens of its repositories), the data types and
// pure functions. The module binds the ports to the `Drizzle*` classes, so they are not exported
// here; specs import them from the `testing` entry point.
export { AuditModule } from './audit.module';
export { EventLogRepository } from './application/ports/event-log.repository';
export {
  ExplanationRepository,
  type CreateExplanationInput
} from './application/ports/explanation.repository';
export {
  TurnRepository,
  type CompleteTurnInput,
  type FailTurnInput,
  type RecordGmResponseEventIdInput,
  type StartTurnInput
} from './application/ports/turn.repository';
export { buildTurnExplanationDossier } from './domain/turn-explanation-dossier';
export { collectOwnerAuditEntries } from './domain/owner-audit';
export type { StartedTurn, TurnRecord } from './domain/turn.types';
export type {
  AuditEventEntry,
  EventMetadata,
  OwnerAuditEntry,
  TurnExplanationDossier
} from './domain/audit.types';
