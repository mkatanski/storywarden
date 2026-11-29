import type { EventLogRepository } from '@storywarden/audit';
import type { OpeningKind } from '../live-session/live-session.types';

/**
 * Logs that the session's opening failed, from its begin whose brief could not be built or from
 * its failure. The opening runs outside any turn, so the entry carries none.
 */
export function logOpeningFailed(
  eventLog: Pick<EventLogRepository, 'append'>,
  sessionId: string,
  openingKind: OpeningKind,
  message: string
): void {
  eventLog.append(
    sessionId,
    'session_opening_failed',
    { openingKind, message },
    { visibility: 'public', turn: undefined }
  );
}

/**
 * Logs that the session's wrap-up failed, from its begin whose brief could not be built or from
 * its failure. The wrap-up runs outside any turn, so the entry carries none.
 */
export function logWrapUpFailed(
  eventLog: Pick<EventLogRepository, 'append'>,
  sessionId: string,
  message: string
): void {
  eventLog.append(
    sessionId,
    'session_wrap_up_failed',
    { message },
    { visibility: 'public', turn: undefined }
  );
}
