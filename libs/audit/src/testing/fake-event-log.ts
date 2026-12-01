import type { TurnMetadata, Visibility } from '@storywarden/shared/domain';
import { notStubbed } from '@storywarden/shared/testing';
import { EventLogRepository } from '../application/ports/event-log.repository';
import type { AppendEventOptions, AuditEventEntry } from '../domain/audit.types';

type FakeEvent = {
  sessionId: string;
  kind: string;
  payload: unknown;
  visibility: Visibility;
  turn: TurnMetadata | undefined;
};

/**
 * An event log that keeps its appends in `events`, so tests can read them back; an append's id is
 * its position in `events`, from 1. It lists nothing: a spec that reads the log uses the SQLite
 * one.
 */
export class FakeEventLog extends EventLogRepository {
  readonly events: FakeEvent[] = [];

  override append(
    sessionId: string,
    kind: string,
    payload: unknown,
    { visibility, turn }: AppendEventOptions
  ): number {
    this.events.push({ sessionId, kind, payload, visibility, turn });
    return this.events.length;
  }

  override checkTurn(): void {
    // It knows no turns, so it takes every one; a spec of the check uses the SQLite log.
  }

  override listRecent(): AuditEventEntry[] {
    return notStubbed('FakeEventLog.listRecent')();
  }

  override listOwnerAudit(): AuditEventEntry[] {
    return notStubbed('FakeEventLog.listOwnerAudit')();
  }

  override listOwnerAuditOfTurn(): AuditEventEntry[] {
    return notStubbed('FakeEventLog.listOwnerAuditOfTurn')();
  }

  override includes(sessionId: string, eventId: number): boolean {
    return this.events[eventId - 1]?.sessionId === sessionId;
  }

  override hasEvent(): boolean {
    return notStubbed('FakeEventLog.hasEvent')();
  }

  override listLatest(): AuditEventEntry[] {
    return notStubbed('FakeEventLog.listLatest')();
  }

  override findLatest(): AuditEventEntry | null {
    return notStubbed('FakeEventLog.findLatest')();
  }
}

/** A fake event log; its `events` hold every append in order. */
export function createFakeEventLog(): FakeEventLog {
  return new FakeEventLog();
}
