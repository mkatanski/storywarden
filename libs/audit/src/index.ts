// Public API of the audit library. Code outside libs/audit/ imports only from here.
// It exports the module, its ports (the injection tokens of its repositories), the commands and
// queries other projects dispatch, the event kinds of the rolls checks appends, which the owner
// audit lists whatever their visibility, the error that refuses a write into a turn or a session
// that has ended, and the data types. The module binds the ports to the `Drizzle*` classes, so
// they are not exported here; specs import them from the `testing` entry point.
export { AuditModule } from './audit.module';
export {
  EventLogRepository,
  type FindLatestEventInput,
  type ListLatestEventsInput
} from './application/ports/event-log.repository';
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
export { AbandonTurnsInProgressCommand } from './application/commands/abandon-turns-in-progress.command';
export { CompleteTurnCommand } from './application/commands/complete-turn.command';
export { FailTurnCommand } from './application/commands/fail-turn.command';
export { RecordGmResponseCommand } from './application/commands/record-gm-response.command';
export { StartTurnCommand } from './application/commands/start-turn.command';
export { GetOwnerAuditQuery } from './application/queries/get-owner-audit.query';
export { GetTurnExplanationQuery } from './application/queries/get-turn-explanation.query';
export type { AbandonedTurn, StartedTurn, TurnRecord } from './domain/turn.types';
export { TurnEndedError, type TurnEndedReason } from './domain/turn-ended.error';
export { DICE_ROLLED, RESOLUTION_RESOLVED } from './domain/roll-events';
export type {
  AppendEventOptions,
  AuditEventEntry,
  OwnerAuditEntry,
  OwnerAuditItem,
  TurnExplanationDossier
} from './domain/audit.types';
