import type { TurnMetadata } from '@storywarden/shared/domain';
import type { AppendEventOptions, AuditEventEntry } from '../../domain/audit.types';

/** Which events `findLatest` looks among: those of `kinds`, and only those of one turn if named. */
export type FindLatestEventInput = {
  readonly kinds: readonly string[];
  readonly turnId?: string;
};

/** Which events `listLatest` lists: the newest `limit` of those of `kinds`. */
export type ListLatestEventsInput = {
  readonly kinds: readonly string[];
  readonly limit: number;
};

/** The append-only log of everything that happened in a session, with each entry's visibility. */
export abstract class EventLogRepository {
  /**
   * Appends one event and returns its id. Its turn must be a turn of the same session, under the
   * policy version the turn started with, still in progress, in a session that is still open: an
   * event into a turn or a session that has ended is refused with `TurnEndedError`, and nothing is
   * appended (`settlesFailedTurn` in the options is the one exception). The check and the insert run
   * in one transaction, so another process cannot end the turn or its session between them.
   */
  abstract append(
    sessionId: string,
    kind: string,
    payload: unknown,
    options: AppendEventOptions
  ): number;
  /**
   * Checks the turn as `append` checks an event's turn, without the exception: throws unless it is
   * a turn of the session, under the policy version it started with, still in progress, in a
   * session that is still open (`TurnEndedError` for the last two). A write that stores the turn
   * without appending an event, such as narrative's pending influence, calls it in the transaction
   * that writes, so nothing lands in a turn or a session that has ended.
   */
  abstract checkTurn(sessionId: string, turn: TurnMetadata): void;
  /** The newest `limit` events of the session, newest first. */
  abstract listRecent(sessionId: string, limit?: number): AuditEventEntry[];
  /**
   * Every event of the session the owner audit lists (`isInOwnerAudit`), oldest first: each roll,
   * whatever its visibility, and each other non-public event.
   */
  abstract listOwnerAudit(sessionId: string): AuditEventEntry[];
  /** Every event of one turn of the session the owner audit lists, oldest first. */
  abstract listOwnerAuditOfTurn(sessionId: string, turnId: string): AuditEventEntry[];
  /** Whether the session's log holds the event; an event of another session is not its. */
  abstract includes(sessionId: string, eventId: number): boolean;
  /** Whether the session logged at least one event of `kind`, whatever its visibility. */
  abstract hasEvent(sessionId: string, kind: string): boolean;
  /**
   * The session's newest `limit` events of the kinds `input` names, newest first, whatever their
   * visibility; events of other kinds between them do not count towards the limit.
   */
  abstract listLatest(sessionId: string, input: ListLatestEventsInput): AuditEventEntry[];
  /**
   * The session's newest event of one of the kinds `input` names, whatever its visibility, among
   * the events of its turn if it names one; null when there is none.
   */
  abstract findLatest(sessionId: string, input: FindLatestEventInput): AuditEventEntry | null;
}
