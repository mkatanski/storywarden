// Public API of the audit domain. Code outside src/domains/audit/ imports only from here.
// It exports the module, the interfaces and data types, and pure functions; never the classes.
export { AuditModule } from './audit-module.js';
export type { EventLog } from './event-log.js';
export { buildTurnExplanationDossier } from './explain-turn.js';
export type { CreateExplanationInput, ExplanationRepository } from './explanation-repository.js';
export { collectOwnerAuditEntries } from './turn-audit.js';
export type {
  CompleteTurnInput,
  FailTurnInput,
  RecordGmResponseEventIdInput,
  StartedTurn,
  StartTurnInput,
  TurnRecord,
  TurnRepository
} from './turn-repository.js';
export type {
  AuditEventEntry,
  EventMetadata,
  OwnerAuditEntry,
  TurnExplanationDossier
} from './types.js';
