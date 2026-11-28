import type { Visibility } from '@storywarden/shared/domain';
import type { EventLogRepository } from '../application/ports/event-log.repository';

type FakeEvent = {
  sessionId: string;
  kind: string;
  payload: unknown;
  visibility: Visibility | undefined;
  metadata: { turnId?: string; policyVersionId?: number } | undefined;
};

/** An event log that keeps its appends in `events`, so tests can read them back. */
type FakeEventLog = Pick<EventLogRepository, 'append'> & { readonly events: FakeEvent[] };

/** A fake event log; its `events` hold every append in order. */
export function createFakeEventLog(): FakeEventLog {
  const events: FakeEvent[] = [];

  return {
    events,
    append(sessionId, kind, payload, visibility, metadata) {
      events.push({ sessionId, kind, payload, visibility, metadata });
      return events.length;
    }
  };
}
