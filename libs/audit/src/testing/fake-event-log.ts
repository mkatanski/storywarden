import type { Visibility } from '@storywarden/shared/domain';
import { notStubbed } from '@storywarden/shared/testing';
import { EventLogRepository } from '../application/ports/event-log.repository';
import type { AuditEventEntry, EventMetadata } from '../domain/audit.types';

type FakeEvent = {
  sessionId: string;
  kind: string;
  payload: unknown;
  visibility: Visibility | undefined;
  metadata: EventMetadata | undefined;
};

/**
 * An event log that keeps its appends in `events`, so tests can read them back. It lists nothing:
 * a spec that reads the log uses the SQLite one.
 */
export class FakeEventLog extends EventLogRepository {
  readonly events: FakeEvent[] = [];

  override append(
    sessionId: string,
    kind: string,
    payload: unknown,
    visibility?: Visibility,
    metadata?: EventMetadata
  ): number {
    this.events.push({ sessionId, kind, payload, visibility, metadata });
    return this.events.length;
  }

  override listRecent(): AuditEventEntry[] {
    return notStubbed('FakeEventLog.listRecent')();
  }

  override listOwnerAudit(): AuditEventEntry[] {
    return notStubbed('FakeEventLog.listOwnerAudit')();
  }

  override hasEvent(): boolean {
    return notStubbed('FakeEventLog.hasEvent')();
  }
}

/** A fake event log; its `events` hold every append in order. */
export function createFakeEventLog(): FakeEventLog {
  return new FakeEventLog();
}
