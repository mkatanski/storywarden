import type { Visibility } from '@storywarden/shared/domain';
import type { AuditEventEntry, EventMetadata } from '../../domain/audit.types';

/** The append-only log of everything that happened in a session, with each entry's visibility. */
export abstract class EventLogRepository {
  /** Appends one event and returns its id. A turn id must name a turn of the same session. */
  abstract append(
    sessionId: string,
    kind: string,
    payload: unknown,
    visibility?: Visibility,
    metadata?: EventMetadata
  ): number;
  /** The newest `limit` events of the session, newest first. */
  abstract listRecent(sessionId: string, limit?: number): AuditEventEntry[];
  /** Every non-public event of the session, oldest first. */
  abstract listOwnerAudit(sessionId: string): AuditEventEntry[];
  /** Whether the session's log holds the event; an event of another session is not its. */
  abstract includes(sessionId: string, eventId: number): boolean;
  /** Whether the session logged at least one event of `kind`, whatever its visibility. */
  abstract hasEvent(sessionId: string, kind: string): boolean;
}
